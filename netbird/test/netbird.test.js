// Module netbird : chargé par le loader réel, face à une fausse API NetBird et de fausses machines (SSH, Docker, WinRM).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';
import { delegable } from '../../../core/backend/src/satellites/delegable.js';
import { composeFiles, containers, newSecrets } from '../backend/stack.js';
import { manualCommands, parseStatus } from '../backend/enroll.js';
import { assertCidr, assertDomain, normUrl } from '../backend/validate.js';

const manifest = createRequire(import.meta.url)('../module.json');
const TOKEN = 'nbp_very-secret-token-0123456789';
const KEY = 'SECRET-SETUP-KEY-0123456789';
const URL_ = 'https://vpn.example.com';
const SSH_PW = 'ssh-password-secret';
const ROOT = 'root-key-0123456789-abcdefghij';
const cleanups = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()(); });

function fakeDb() {
  const cols = new Map();
  const match = (d, f) => Object.entries(f).every(([k, v]) => d[k] === v);
  const make = () => {
    const rows = [];
    return {
      rows, createIndex: async () => 'ok',
      find: (f = {}) => ({ toArray: async () => rows.filter((d) => match(d, f)).map((x) => structuredClone(x)) }),
      findOne: async (f) => { const r = rows.find((d) => match(d, f)); return r ? structuredClone(r) : null; },
      insertOne: async (d) => { rows.push(structuredClone(d)); return {}; }, deleteMany: async () => ({}), updateMany: async () => ({}),
      updateOne: async (f, u, o = {}) => {
        let d = rows.find((x) => match(x, f));
        if (!d) { if (!o.upsert) return { matchedCount: 0 }; d = { ...f }; rows.push(d); }
        Object.assign(d, structuredClone(u.$set ?? {}));
        return { matchedCount: 1 };
      },
    };
  };
  return { collection: (n) => { if (!cols.has(n)) cols.set(n, make()); return cols.get(n); }, listCollections: () => ({ toArray: async () => [] }), cols };
}

const freshWorld = () => ({
  calls: [], ssh: [], docker: [], winrm: [], containers: [], down: false, seq: 0,
  peers: [
    { id: 'p1', name: 'gateway', ip: '100.64.0.1', connected: true, groups: [{ id: 'g1', name: 'routers' }] },
    { id: 'p2', name: 'laptop', ip: '100.64.0.2', connected: true, groups: [{ id: 'g2', name: 'users' }] },
  ],
  groups: [{ id: 'g1', name: 'routers', peers: [] }], policies: [{ id: 'po1', name: 'Default', enabled: true, rules: [{ enabled: true, action: 'accept', sources: [{ name: 'All' }], destinations: [{ name: 'All' }] }] }],
  networks: [], routers: [{ id: 'r1', peer: 'p1', enabled: true }], keys: [],
});

function fakeRest(world) {
  const ok = (body) => ({ status: 200, ok: true, body });
  return {
    async request(o) {
      if (o.url) return o.url.endsWith('/api/instance') ? ok({ setup_required: true }) : { status: 404 };
      world.calls.push({ method: o.method, base: o.baseUrl, path: o.path, json: o.json, auth: o.auth?.value });
      if (world.down) throw Object.assign(new Error('boom'), { code: 'CONNECT' });
      if (o.path === 'setup') return ok({ user_id: 'u1', email: o.json.email, personal_access_token: TOKEN });
      if (o.auth?.value !== `Token ${TOKEN}`) return { status: 401, ok: false, body: { message: 'REMOTE TEXT' } };
      const add = (list, data) => { const item = { id: `x${++world.seq}`, ...data }; list.push(item); return ok(item); };
      const p = o.path; const m = o.method;
      const lists = { peers: world.peers, groups: world.groups, policies: world.policies, networks: world.networks, 'networks/routers': world.routers, 'setup-keys': world.keys };
      if (m === 'GET') return lists[p] ? ok(structuredClone(lists[p])) : ok([]);
      if (p === 'setup-keys' && m === 'POST') { world.keys.push({ id: 'k1', name: o.json.name, type: o.json.type, valid: true }); return ok({ id: 'k1', ...o.json, key: KEY }); }
      if (m === 'POST' && lists[p]) return add(lists[p], o.json);
      if (m === 'POST' && /^networks\/\w+\/(resources|routers)$/.test(p)) return add([], o.json);
      if (m === 'DELETE') return ok(null);
      return ok({ id: p.split('/').pop(), ...o.json });
    },
  };
}

const fakeSsh = (world) => ({
  async exec(target, command, { stdin } = {}) {
    world.ssh.push({ host: target.host, command, stdin });
    const stdout = command.includes('netbird status') ? '{"netbirdIp":"100.64.0.9/16","management":{"connected":true}}\n' : '';
    return { code: 0, stdout, stderr: '' };
  },
  async close() {},
});

const fakeDocker = (world) => ({
  client: () => ({
    listContainers: async () => world.containers.map((c) => ({ Id: c.id, Names: [`/${c.name}`], Labels: c.spec.Labels ?? {}, State: 'running', Image: c.spec.Image })),
    pullImage: async (i) => { world.docker.push(['pull', i]); },
    listNetworks: async () => [], createNetwork: async (s) => { world.docker.push(['network', s.Name]); }, createVolume: async (s) => { world.docker.push(['volume', s.Name]); },
    createContainer: async (spec) => { const id = `c${++world.seq}`; world.containers.push({ id, name: spec.name ?? id, spec }); world.docker.push(['create', spec.name, spec]); return { id }; },
    putArchive: async (id, a) => { world.docker.push(['archive', a.path, a.files]); },
    start: async () => {}, remove: async (id) => { world.containers = world.containers.filter((c) => c.id !== id); },
    exec: async () => ({ code: 0, stdout: '{"netbirdIp":"100.64.0.10/16","management":{"connected":true}}', stderr: '' }),
  }),
  async close() {},
});

const fakeWinrm = (world) => ({
  async run(target, pipelines) {
    world.winrm.push({ target, pipelines });
    return pipelines.map((p) => ({ output: p[0].name === 'Get-Content' ? ['{"netbirdIp":"100.64.0.11/16","management":{"connected":true}}'] : [], errors: [] }));
  },
});

async function setup(world = freshWorld()) {
  const repos = memoryRepos();
  const pw = await hashPassword('correct-horse');
  for (const role of ['admin', 'operator', 'viewer']) await repos.users.create({ email: `${role}@x.io`, passwordHash: pw, role });
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(40), LOG_LEVEL: 'silent', MCP_API_KEY: ROOT, SCHEDULER_ENABLED: 'false' });
  const db = fakeDb();
  const app = await buildServer({ withDb: false, repos, config, db, crypto: createCrypto({ masterKey: 'e'.repeat(64) }), connectorOverrides: { rest: fakeRest(world), ssh: fakeSsh(world), docker: fakeDocker(world), winrm: fakeWinrm(world) } });
  await app.ready();
  cleanups.push(() => app.close());
  const login = async (role) => ({ authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@x.io`, password: 'correct-horse' } })).json().accessToken}` });
  const admin = await login('admin'); const operator = await login('operator'); const viewer = await login('viewer');
  const events = [];
  app.modules.bus.onAny((e) => { if (e.moduleId === 'netbird') events.push(e); });
  const create = async (moduleId, name, cfg) => {
    const r = await app.inject({ method: 'POST', url: '/api/instances', headers: admin, payload: { moduleId, name, visibility: 'shared', config: cfg } });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const mk = (extra = {}) => create('netbird', 'NB', { instanceName: 'NB', serverUrl: URL_, apiToken: TOKEN, ...extra });
  const linux = () => create('linux-host-monitor', 'srv', { instanceName: 'srv', host: '10.0.0.5', username: 'root', password: SSH_PW, authType: 'password' });
  const dockerHost = () => create('docker-manager', 'dock', { instanceName: 'dock', connectionType: 'ssh', host: '10.0.0.6', username: 'root', password: SSH_PW, authType: 'password' });
  const call = (inst, method, path, headers = admin, payload) => app.inject({ method, url: `/api/modules/netbird/instances/${inst.id}${path}`, headers, payload });
  return { app, db, admin, operator, viewer, mk, linux, dockerHost, call, events, world };
}
const types = (events) => events.map((e) => e.type).filter((t) => t !== 'netbird.metrics');
const noSecret = (value) => { const raw = JSON.stringify(value); for (const s of [TOKEN, KEY, SSH_PW, 'REMOTE TEXT']) assert.equal(raw.includes(s), false, `fuite : ${s}`); };

test('manifeste : chargé sans erreur et délégable aux satellites', async () => {
  const { app } = await setup();
  const entry = app.modules.registry.get('netbird');
  assert.equal(entry.status, 'loaded', String(entry.error));
  assert.equal(delegable(manifest).ok, true);
});

test('validation des entrées', () => {
  assert.equal(normUrl(''), 'https://api.netbird.io');
  assert.equal(normUrl('https://vpn.example.com/'), URL_);
  for (const bad of ['ftp://x.io', 'https://u:p@x.io', 'https://x.io/path', 'x']) assert.throws(() => normUrl(bad), { code: 'invalid_url' }, bad);
  assert.equal(assertCidr('192.168.1.0/24'), '192.168.1.0/24');
  for (const bad of ['192.168.1.0', '999.1.1.0/24', '10.0.0.0/4', '1.2.3.4/33']) assert.throws(() => assertCidr(bad), { code: 'invalid_cidr' }, bad);
  for (const bad of ['localhost', '10.0.0.1', 'a.example.com:443', 'https://a.io', 'a`.io']) assert.throws(() => assertDomain(bad), { code: 'invalid_domain' }, bad);
  assert.deepEqual(parseStatus('bruit\n{"netbirdIp":"100.1.2.3/16","management":{"connected":true}}'), { ip: '100.1.2.3', connected: true });
  assert.match(manualCommands({ key: 'k', url: URL_ }).docker, /NB_SETUP_KEY=k -e NB_MANAGEMENT_URL=https:\/\/vpn\.example\.com/);
});

test('pile : versions épinglées, pas de socket Docker, secrets hors ligne de commande', () => {
  const secrets = newSecrets();
  const stack = { domain: 'vpn.example.com', email: 'a@x.io', tls: 'traefik' };
  const files = composeFiles(stack, secrets, { instanceId: 'i1', setupPat: true });
  const compose = JSON.parse(files['docker-compose.yml']);
  assert.deepEqual(Object.keys(compose.services), ['netbird-server', 'dashboard', 'traefik']);
  assert.equal(JSON.stringify(compose).includes('docker.sock'), false);
  assert.equal(JSON.stringify(compose).includes(':latest'), false);
  assert.equal(JSON.stringify(compose).includes(secrets.storeKey), false);
  assert.equal(JSON.parse(files['config.yaml']).server.store.encryptionKey, secrets.storeKey);
  assert.equal(compose.services['netbird-server'].environment.NB_SETUP_PAT_ENABLED, 'true');
  assert.equal(containers({ ...stack, tls: 'external' }, secrets).length, 2);
});

test('collecte : instantané, alertes, aucun secret', async () => {
  const { mk, call, events, world, db } = await setup();
  const inst = await mk({ watchPeers: 'users' });
  assert.equal((await call(inst, 'POST', '/refresh')).json().status, 'ok');
  const { snapshot: s } = (await call(inst, 'GET', '/latest')).json();
  assert.deepEqual([s.counts.peers, s.counts.online, s.counts.gateways, s.openPolicy], [2, 2, 1, true]);
  assert.deepEqual(types(events), []); // première collecte : rien à annoncer
  world.peers[0].connected = false; world.peers[1].connected = false;
  world.peers.push({ id: 'p3', name: 'new', ip: '100.64.0.3', connected: true, approval_required: true });
  await call(inst, 'POST', '/refresh'); await call(inst, 'POST', '/refresh');
  assert.deepEqual(types(events).sort(), ['netbird.gateway.offline', 'netbird.peer.added', 'netbird.peer.approval-required', 'netbird.peer.offline']);
  events.length = 0;
  world.down = true;
  assert.equal((await call(inst, 'POST', '/refresh')).json().status, 'degraded');
  assert.equal((await call(inst, 'POST', '/refresh')).json().status, 'down');
  assert.deepEqual(types(events), ['netbird.down']);
  world.down = false; await call(inst, 'POST', '/refresh');
  assert.ok(types(events).includes('netbird.recovered'));
  noSecret([events.map((e) => e.payload), db.cols.get('mod_netbird_state')?.rows]);
});

test('ressources : droits, écriture, journal ; URL changée = jeton non réutilisé', async () => {
  const { app, mk, call, admin, operator, viewer, events, world } = await setup();
  const inst = await mk();
  assert.equal((await call(inst, 'GET', '/r/peers', viewer)).json().items.length, 2);
  assert.equal((await call(inst, 'POST', '/r/groups', viewer, { name: 'x' })).statusCode, 403);
  assert.equal((await call(inst, 'GET', '/r/users', operator)).statusCode, 403);
  assert.equal((await call(inst, 'GET', '/hosts', operator)).statusCode, 403);
  const created = await call(inst, 'POST', '/r/groups', operator, { name: 'new' });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal((await call(inst, 'DELETE', '/r/groups/g1', operator)).statusCode, 200);
  assert.equal((await call(inst, 'POST', '/r/resources?parent=../peers', operator, { name: 'a', address: '10.0.0.0/24', enabled: true, groups: [] })).statusCode, 400);
  assert.deepEqual(events.filter((e) => e.type === 'netbird.action').map((e) => e.payload.op), ['groups.create', 'groups.remove']);
  const probe = (payload) => app.inject({ method: 'POST', url: '/api/modules/netbird/test-connection', headers: admin, payload });
  assert.equal((await probe({ serverUrl: URL_, instanceId: inst.id })).json().ok, true);
  const before = world.calls.length;
  assert.deepEqual((await probe({ serverUrl: 'https://evil.example.com', instanceId: inst.id })).json(), { ok: false, error: 'AUTH' });
  assert.equal(world.calls.length, before);
});

test('enrôlement : clé à usage unique par stdin, réservé admin sur une machine déclarée', async () => {
  const { mk, linux, dockerHost, call, operator, world, events } = await setup();
  const inst = await mk();
  const host = await linux();
  assert.equal((await call(inst, 'POST', '/enroll', operator, { method: 'ssh', hostRef: host.id })).statusCode, 403);
  const r = await call(inst, 'POST', '/enroll', undefined, { method: 'ssh', hostRef: host.id, hostname: 'web1', groups: ['g1'] });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { method: 'ssh', host: 'srv', ip: '100.64.0.9', connected: true });
  const cmd = world.ssh.at(-1);
  assert.equal(cmd.stdin, KEY);
  assert.equal(cmd.command.includes(KEY), false);
  assert.deepEqual(world.calls.find((c) => c.path === 'setup-keys' && c.method === 'POST').json, { name: 'ologicos web1', type: 'one-off', expires_in: 86400, auto_groups: ['g1'], usage_limit: 1 });
  assert.equal((await call(inst, 'POST', '/enroll', undefined, { method: 'ssh', hostRef: host.id, hostname: 'a;rm -rf /' })).statusCode, 400);
  const keysBefore = world.keys.length;
  assert.equal((await call(inst, 'POST', '/enroll', undefined, { method: 'ssh', hostRef: 'nope' })).statusCode, 404);
  assert.equal(world.keys.length, keysBefore); // pas de clé orpheline
  const win = await call(inst, 'POST', '/enroll', operator, { method: 'windows', windows: { host: '10.0.0.7', username: 'Administrator', password: 'win-pass' } });
  assert.equal(win.json().ip, '100.64.0.11', win.body);
  const manual = await call(inst, 'POST', '/enroll', operator, { method: 'manual' });
  assert.ok(manual.json().commands.linux.includes(KEY));
  const d = await dockerHost();
  const dr = await call(inst, 'POST', '/enroll', undefined, { method: 'docker', hostRef: d.id });
  assert.equal(dr.json().ip, '100.64.0.10', dr.body);
  noSecret([events.map((e) => e.payload), r.json(), win.json(), dr.json()]);
});

for (const kind of ['ssh', 'docker']) {
  test(`déploiement sur ${kind === 'ssh' ? 'une machine Linux' : 'un hôte Docker'} : amorçage puis fermeture de la route de création`, async () => {
    const { app, linux, dockerHost, call, admin, operator, world, events } = await setup();
    const host = kind === 'ssh' ? await linux() : await dockerHost();
    const created = await app.inject({ method: 'POST', url: '/api/instances', headers: admin, payload: { moduleId: 'netbird', name: 'NB', config: { instanceName: 'NB', mode: 'deploy', hostKind: kind, hostRef: host.id } } });
    assert.equal(created.statusCode, 201, created.body);
    const inst = created.json();
    const payload = { domain: 'vpn.example.com', email: 'a@x.io', ownerEmail: 'a@x.io', ownerPassword: 'owner-password', confirm: true };
    assert.equal((await call(inst, 'POST', '/server/deploy', operator, payload)).statusCode, 403);
    assert.equal((await call(inst, 'POST', '/server/deploy', admin, payload)).statusCode, 202);
    let state;
    for (let i = 0; i < 200; i++) {
      state = (await call(inst, 'GET', '/server', admin)).json();
      if (state.deploy?.status !== 'running') break;
      await new Promise((res) => setTimeout(res, 10));
    }
    assert.equal(state.deploy.status, 'completed', JSON.stringify(state));
    assert.ok(types(events).includes('netbird.deploy.completed'));
    const saved = (await app.inject({ method: 'GET', url: `/api/instances/${inst.id}`, headers: admin })).json().config;
    assert.deepEqual([saved.serverUrl, saved.apiToken, saved.stackSecrets], [URL_, '********', '********']);
    if (kind === 'ssh') {
      const composes = world.ssh.filter((c) => c.command.includes('docker-compose.yml')).map((c) => c.stdin);
      assert.equal(composes.length, 2);
      assert.ok(composes[0].includes('NB_SETUP_PAT_ENABLED') && !composes[1].includes('NB_SETUP_PAT_ENABLED'));
    } else {
      assert.deepEqual(world.containers.map((c) => c.name).sort(), ['netbird-dashboard', 'netbird-server', 'netbird-traefik']);
      assert.equal(world.containers.find((c) => c.name === 'netbird-server').spec.Env.length, 0);
      assert.ok(world.docker.some((d) => d[0] === 'archive' && d[2][0].name === 'config.yaml'));
    }
    assert.equal((await call(inst, 'POST', '/server/deploy', admin, payload)).statusCode, 409);
    // La mise à jour partielle de l'instance a conservé la machine : mise à jour et sauvegarde fonctionnent.
    const up = await call(inst, 'POST', '/server/upgrade', admin, { server: '0.86.0', confirm: true });
    assert.equal(up.json().versions?.server, '0.86.0', up.body);
    assert.equal((await call(inst, 'POST', '/server/upgrade', admin, { server: 'latest', confirm: true })).statusCode, 400);
    if (kind === 'ssh') {
      const b = await call(inst, 'POST', '/server/backup', admin, {});
      assert.match(b.json().file ?? '', /^netbird-.*\.tgz$/, b.body);
    }
    noSecret([events.map((e) => e.payload), state]);
  });
}

test('assistants satellites : objets NetBird créés, sans doublon', async () => {
  const { mk, call, world } = await setup();
  const inst = await mk();
  const a = await call(inst, 'POST', '/satellite/master-access', undefined, {});
  assert.equal(a.statusCode, 200, a.body);
  await call(inst, 'POST', '/satellite/master-access', undefined, {});
  assert.equal(world.groups.filter((g) => g.name === 'ologicos-master').length, 1);
  assert.equal(world.policies.filter((p) => p.name === 'ologicos-satellites-to-master').length, 1);
  const rule = world.policies.at(-1).rules[0];
  assert.deepEqual([rule.protocol, rule.ports, rule.bidirectional], ['tcp', ['3001'], false]);
  const g = await call(inst, 'POST', '/satellite/gateway', undefined, { name: 'chalet', peerId: 'p1', cidr: '192.168.9.0/24' });
  assert.equal(g.statusCode, 200, g.body);
  assert.ok(world.calls.some((c) => /^networks\/\w+\/routers$/.test(c.path) && c.json.peer === 'p1' && c.json.masquerade === true));
  assert.equal((await call(inst, 'POST', '/satellite/gateway', undefined, { name: 'chalet', peerId: 'p1', cidr: '192.168.9.0/24' })).statusCode, 409);
});

test('MCP : lecture, écriture sans secret rendu, outils d\'administration refusés à la clé API', async () => {
  const { app, mk } = await setup();
  const inst = await mk();
  await app.listen({ host: '127.0.0.1', port: 0 });
  const c = new Client({ name: 't', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.server.address().port}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${ROOT}` } } }));
  cleanups.push(() => c.close());
  const run = (name, args = {}) => c.callTool({ name, arguments: { instanceId: inst.id, ...args } });
  const status = JSON.parse((await run('netbird_get_status')).content[0].text);
  assert.equal(status.counts.peers, 2);
  const listed = await run('netbird_list', { resource: 'peers' });
  assert.ok(listed.content[0].text.includes('laptop'), listed.content[0].text);
  const cut = JSON.parse((await run('netbird_list', { resource: 'peers', limit: 1 })).content[0].text);
  assert.deepEqual([cut.items.length, cut.total, cut.truncated], [1, 2, true]);
  const saved = await run('netbird_save', { resource: 'setup-keys', data: { name: 'k', type: 'one-off', expires_in: 86400, auto_groups: [], usage_limit: 1 } });
  assert.ok(!saved.isError, saved.content[0].text);
  noSecret(saved);
  assert.equal((await run('netbird_list', { resource: 'users' })).isError, true);
  assert.equal((await run('netbird_list_users', { resource: 'users' }).catch(() => ({ isError: true }))).isError, true);
});
