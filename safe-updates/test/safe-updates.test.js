import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunner } from '../backend/run.js';
import { GUARDED, protectTargets } from '../backend/guard.js';

// Collection minimale en mémoire : égalité et `$in`.
function collection() {
  const docs = [];
  const match = (d, f) => Object.entries(f).every(([k, v]) => (v && v.$in ? v.$in.includes(d[k]) : d[k] === v));
  return {
    docs,
    insertOne: async (d) => { docs.push(structuredClone(d)); },
    findOne: async (f) => structuredClone(docs.find((d) => match(d, f)) ?? null),
    find: (f) => ({ toArray: async () => structuredClone(docs.filter((d) => match(d, f))) }),
    updateOne: async (f, { $set }) => { Object.assign(docs.find((d) => match(d, f)) ?? {}, $set); },
    updateMany: async (f, { $set }) => { docs.filter((d) => match(d, f)).forEach((d) => Object.assign(d, $set)); },
    deleteOne: async (f) => { const i = docs.findIndex((d) => match(d, f)); if (i >= 0) docs.splice(i, 1); },
  };
}

const PRINCIPAL = { actor: 'u', userId: 'u1', role: 'admin', modules: ['*'] };
const fail = (message) => ({ found: true, isError: true, message });

/** Faux MCP : `over[outil]` remplace la réponse par défaut ; `calls` garde l'ordre des appels. */
function setup(over = {}) {
  const calls = []; const events = []; const cols = {};
  let clock = 1_000_000;
  const world = { uptime: 100_000, rebootRequired: false, failed: ['old.service'], guest: 'running', hidden: false };
  const answers = {
    proxmox_ve_list_guests: () => ({ guests: [{ vmid: 101, type: 'qemu', node: 'pve1', name: 'web01', status: world.guest }] }),
    linux_host_monitor_get_host_status: () => ({ status: 'ok', hostname: 'web01.lan', uptimeSec: world.uptime, failedServices: world.failed, rebootRequired: world.rebootRequired }),
    linux_host_monitor_check_available_updates: () => ({ total: 3, security: [{ name: 'openssl' }], securityKnown: true }),
    proxmox_ve_create_snapshot: () => ({ upid: 'UPID:snap' }),
    proxmox_ve_get_task: () => ({ status: 'stopped', exitstatus: 'OK' }),
    incident_center_create_maintenance: () => ({ maintenanceId: 'm1' }),
    incident_center_end_maintenance: () => ({}),
    linux_host_monitor_apply_security_updates: () => ({ status: 'done', ok: true, runId: 'r', packages: 1 }),
    linux_host_monitor_reboot_host: () => { world.uptime = 5; world.rebootRequired = false; return {}; },
    proxmox_ve_rollback_snapshot: () => { world.guest = 'stopped'; return { upid: 'UPID:rb' }; },
    proxmox_ve_guest_power: () => ({ upid: 'UPID:start' }),
    proxmox_ve_delete_snapshot: () => ({ upid: 'UPID:del' }),
    ...over,
  };
  const ctx = {
    moduleId: 'safe-updates',
    db: { collection: (n) => (cols[n] ??= collection()) },
    events: { emit: (type, payload) => events.push({ type, payload }) },
    mcp: {
      precheck: async () => ({ ok: !world.hidden }),
      callTool: async (name, args, principal) => {
        calls.push({ name, args, principal });
        if (!answers[name]) return { found: false };
        const v = answers[name](args, world);
        return v?.isError ? v : { found: true, isError: false, value: v };
      },
    },
  };
  const runner = createRunner(ctx, { now: () => clock, sleep: async (ms) => { clock += ms || 1; } });
  const names = () => calls.map((c) => c.name);
  return { runner, calls, names, events, cols, world, answers };
}

async function prepared(over) {
  const s = setup(over);
  s.target = await s.runner.createTarget(PRINCIPAL, { proxmoxInstanceId: 'px', linuxInstanceId: 'lx', node: 'pve1', type: 'qemu', vmid: 101 });
  s.run = async (input = {}) => {
    const { run, done } = await s.runner.start(PRINCIPAL, { targetId: s.target._id, scope: 'security', ...input }, 'u');
    await done;
    return s.runner.getRun(PRINCIPAL, run._id);
  };
  return s;
}

test('succès : instantané avant la mise à jour, fenêtre close, droits transmis', async () => {
  const s = await prepared();
  const run = await s.run();
  assert.equal(run.status, 'success');
  const n = s.names();
  assert.ok(n.indexOf('proxmox_ve_create_snapshot') < n.indexOf('linux_host_monitor_apply_security_updates'));
  assert.ok(n.includes('incident_center_end_maintenance'));
  assert.ok(s.calls.every((c) => c.principal.userId === 'u1'));
  assert.equal(run.snapshot.ready, true);
  assert.equal(s.events.at(-1).type, 'safe-updates.run-succeeded');
});

test('instantané en échec : aucune mise à jour', async () => {
  const s = await prepared({ proxmox_ve_get_task: () => ({ status: 'stopped', exitstatus: 'snapshot feature is not available' }) });
  const run = await s.run();
  assert.equal(run.status, 'aborted');
  assert.equal(run.error, 'TASK_FAILED');
  assert.ok(!s.names().includes('linux_host_monitor_apply_security_updates'));
});

test('rien à installer : pas d’instantané', async () => {
  const s = await prepared({ linux_host_monitor_check_available_updates: () => ({ total: 2, security: [], securityKnown: true }) });
  assert.equal((await s.run()).status, 'nothing');
  assert.ok(!s.names().includes('proxmox_ve_create_snapshot'));
});

test('rien à faire au moment d’installer : étape ignorée, pas d’échec', async () => {
  const s = await prepared({ linux_host_monitor_apply_security_updates: () => ({ status: 'nothing_to_do' }) });
  const run = await s.run();
  assert.equal(run.status, 'success');
  assert.equal(run.steps.find((x) => x.id === 'update').state, 'skipped');
});

test('installation longue puis en échec : suivi, fenêtre close, retour arrière et redémarrage de l’invité', async () => {
  let polls = 0;
  const s = await prepared({
    linux_host_monitor_apply_security_updates: () => ({ status: 'running', runId: 'r' }),
    linux_host_monitor_get_update_run: () => (++polls < 3 ? { status: 'running' } : { status: 'done', ok: false, code: 100, tail: 'dpkg error' }),
  });
  const run = await s.run();
  assert.equal(run.status, 'failed');
  assert.equal(run.error, 'UPDATE_FAILED');
  assert.equal(polls, 3);
  assert.ok(s.names().includes('incident_center_end_maintenance'));
  const { done } = await s.runner.startRollback(PRINCIPAL, run._id);
  await done;
  assert.equal((await s.runner.getRun(PRINCIPAL, run._id)).status, 'rolled_back');
  assert.equal(s.calls.find((c) => c.name === 'proxmox_ve_guest_power').args.action, 'start');
});

test('redémarrage autorisé seulement sur demande', async () => {
  const s = await prepared();
  s.world.rebootRequired = true;
  assert.equal((await s.run()).steps.find((x) => x.id === 'reboot').info.pending, true);
  assert.ok(!s.names().includes('linux_host_monitor_reboot_host'));
  assert.equal((await s.run({ reboot: true })).status, 'success');
  assert.ok(s.names().includes('linux_host_monitor_reboot_host'));
});

test('hôte qui ne revient pas : échec', async () => {
  const s = await prepared({ linux_host_monitor_reboot_host: () => ({}) });
  s.world.rebootRequired = true;
  assert.equal((await s.run({ reboot: true })).error, 'HOST_NOT_BACK');
});

test('nouveau service en échec seulement', async () => {
  const s = await prepared({ linux_host_monitor_apply_security_updates: (_a, w) => { w.failed = ['old.service', 'nginx.service']; return { status: 'done', ok: true }; } });
  const run = await s.run();
  assert.equal(run.error, 'SERVICES_FAILED');
  assert.deepEqual(run.steps.find((x) => x.id === 'health').info.detail, ['nginx.service']);
});

test('sans Centre d’incidents : étape ignorée, mise à jour faite', async () => {
  const s = await prepared({ incident_center_create_maintenance: () => fail('module indisponible') });
  const run = await s.run();
  assert.equal(run.status, 'success');
  assert.equal(run.steps.find((x) => x.id === 'maintenance').state, 'skipped');
});

test('vmid réutilisé : arrêt avant toute action', async () => {
  const s = await prepared();
  s.cols.targets.docs[0].guestName = 'ancien';
  const run = await s.run();
  assert.equal(run.error, 'GUEST_CHANGED');
  assert.ok(!s.names().includes('proxmox_ve_create_snapshot'));
});

test('un seul traitement par machine ; interruption au démarrage', async () => {
  const s = await prepared();
  const first = await s.runner.start(PRINCIPAL, { targetId: s.target._id, scope: 'security' });
  await assert.rejects(s.runner.start(PRINCIPAL, { targetId: s.target._id, scope: 'security' }), { code: 'BUSY' });
  await first.done;
  s.cols.runs.docs[0].status = 'running';
  await s.runner.markInterrupted();
  assert.equal(s.cols.runs.docs[0].status, 'interrupted');
});

test('instances invisibles : ni cible, ni run, ni lancement', async () => {
  const s = await prepared();
  await s.run();
  s.world.hidden = true;
  assert.deepEqual(await s.runner.visibleTargets(PRINCIPAL), []);
  assert.deepEqual(await s.runner.listRuns(PRINCIPAL), []);
  await assert.rejects(s.runner.start(PRINCIPAL, { targetId: s.target._id, scope: 'all' }), { code: 'TARGET_NOT_FOUND' });
});

test('noms différents : confirmation exigée', async () => {
  const s = setup({ linux_host_monitor_get_host_status: () => ({ status: 'ok', hostname: 'db02' }) });
  const input = { proxmoxInstanceId: 'px', linuxInstanceId: 'lx', node: 'pve1', type: 'qemu', vmid: 101 };
  await assert.rejects(s.runner.createTarget(PRINCIPAL, input), { code: 'NAME_MISMATCH' });
  assert.ok(await s.runner.createTarget(PRINCIPAL, { ...input, confirmMismatch: true }));
});

test('lecture Proxmox : une panne passagère est réessayée, pas une erreur d’authentification', async () => {
  const s = await prepared();
  const list = () => s.calls.filter((c) => c.name === 'proxmox_ve_list_guests').length;
  const original = s.answers.proxmox_ve_list_guests;
  let left = 2;
  s.answers.proxmox_ve_list_guests = (...a) => (left-- > 0 ? fail('TIMEOUT') : original(...a));
  assert.equal((await s.run()).status, 'success');
  s.answers.proxmox_ve_list_guests = () => fail('AUTH');
  const before = list();
  assert.equal((await s.run()).error, 'AUTH');
  assert.equal(list() - before, 1);
});

test('protection : une machine préparée est refusée, sauf si son cluster a disparu', async () => {
  const s = await prepared();
  let spec; let clusters = [{ instanceId: 'px' }];
  protectTargets({ mcp: { guard: (g) => { spec = g; } }, db: { collection: (n) => s.cols[n] }, instancesIndex: { list: async () => clusters } });
  assert.deepEqual(spec.tools, GUARDED);
  assert.match((await spec.check({ instanceId: 'lx' })).message, new RegExp(s.target._id));
  assert.equal(await spec.check({ instanceId: 'autre' }), null);
  clusters = [];
  assert.equal(await spec.check({ instanceId: 'lx' }), null);
});
