// Machine à états d'une mise à jour encadrée : instantané → maintenance → mise à jour → santé. Aucun import d'un autre
// module : tout passe par les outils MCP (`ctx.mcp.callTool`) avec les droits de la personne qui agit.
import { randomUUID } from 'node:crypto';

export const SCOPES = ['security', 'all'];
const MIN = 60_000;
export const DEFAULTS = {
  pollMs: 5000, taskTimeoutMs: 15 * MIN, updateTimeoutMs: 35 * MIN, bootTimeoutMs: 10 * MIN, settleMs: 30_000, maintenanceMin: 120,
};
const ACTIVE = ['running', 'rolling_back'];
/** Pannes passagères d'une lecture Proxmox (redémarrage d'OlogicOS, API chargée) : quelques essais avant d'abandonner. */
const TRANSIENT = /^(TIMEOUT|CONNECT|UNAVAILABLE|http_5\d\d)$/;
const READ_ATTEMPTS = 3;

export class RunError extends Error {
  constructor(code, detail) { super(code); this.code = code; if (detail !== undefined) this.detail = detail; }
}

export function createRunner(ctx, options = {}) {
  const cfg = { ...DEFAULTS, now: () => Date.now(), sleep: (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); }), ...options };
  const targets = () => ctx.db.collection('targets');
  const runs = () => ctx.db.collection('runs');
  const locks = new Set();
  const at = () => new Date(cfg.now()).toISOString();

  async function call(principal, name, args) {
    const r = await ctx.mcp.callTool(name, args, principal);
    if (!r?.found) throw new RunError('TOOL_UNAVAILABLE', name);
    if (r.isError) throw new RunError(String(r.message).slice(0, 200), name);
    return r.value;
  }
  /** Droit de la personne sur les deux instances de la cible (sinon la cible et ses runs lui sont invisibles). */
  async function canSee(principal, t) {
    const [a, b] = await Promise.all([
      ctx.mcp.precheck('proxmox_ve_list_guests', { instanceId: t.proxmoxInstanceId }, principal),
      ctx.mcp.precheck('linux_host_monitor_get_host_status', { instanceId: t.linuxInstanceId }, principal),
    ]);
    return a?.ok === true && b?.ok === true;
  }
  async function visibleTargets(principal) {
    const out = [];
    for (const t of await targets().find({}).toArray()) if (await canSee(principal, t)) out.push(t);
    return out;
  }
  async function targetFor(principal, id) {
    const t = await targets().findOne({ _id: String(id) });
    if (!t || !(await canSee(principal, t))) throw new RunError('TARGET_NOT_FOUND');
    return t;
  }
  async function runFor(principal, id) {
    const run = await runs().findOne({ _id: String(id) });
    if (!run) throw new RunError('RUN_NOT_FOUND');
    await targetFor(principal, run.targetId).catch(() => { throw new RunError('RUN_NOT_FOUND'); });
    return run;
  }

  const hostStatus = async (p, t) => {
    try { return await call(p, 'linux_host_monitor_get_host_status', { instanceId: t.linuxInstanceId, fresh: true }); } catch (e) {
      throw e.code === 'UNAVAILABLE' ? new RunError('HOST_UNREACHABLE') : e;
    }
  };
  async function findGuest(p, t) {
    let r;
    for (let attempt = 1; !r; attempt += 1) {
      try { r = await call(p, 'proxmox_ve_list_guests', { instanceId: t.proxmoxInstanceId, limit: 500, fresh: true }); } catch (e) {
        if (attempt >= READ_ATTEMPTS || !TRANSIENT.test(e.code)) throw e;
        await cfg.sleep(cfg.pollMs);
      }
    }
    const g = (r.guests ?? []).find((x) => Number(x.vmid) === t.vmid && x.type === t.type);
    if (!g) throw new RunError('GUEST_NOT_FOUND');
    // Un vmid libéré puis réutilisé désignerait une autre machine.
    if (t.guestName && g.name !== t.guestName) throw new RunError('GUEST_CHANGED');
    return g;
  }

  async function createTarget(principal, input) {
    const t = {
      _id: randomUUID(), proxmoxInstanceId: String(input.proxmoxInstanceId), linuxInstanceId: String(input.linuxInstanceId),
      node: String(input.node), type: String(input.type), vmid: Number(input.vmid), createdAt: at(),
    };
    if (!(await canSee(principal, t))) throw new RunError('TARGET_NOT_FOUND');
    if (await targets().findOne({ proxmoxInstanceId: t.proxmoxInstanceId, vmid: t.vmid })) throw new RunError('TARGET_EXISTS');
    const guest = await findGuest(principal, t);
    const host = await hostStatus(principal, t);
    const short = (s) => String(s ?? '').trim().toLowerCase().split('.')[0];
    if (short(guest.name) !== short(host.hostname) && input.confirmMismatch !== true) {
      throw new RunError('NAME_MISMATCH', { guest: guest.name ?? null, host: host.hostname ?? null });
    }
    Object.assign(t, { guestName: guest.name ?? null, hostName: host.hostname ?? null, name: guest.name || host.hostname || `${t.type}/${t.vmid}` });
    await targets().insertOne(t);
    return t;
  }
  async function removeTarget(principal, id) {
    const t = await targetFor(principal, id);
    if (await runs().findOne({ targetId: t._id, status: { $in: ACTIVE } })) throw new RunError('BUSY');
    await targets().deleteOne({ _id: t._id });
  }

  // ── Journal d'un run ────────────────────────────────────────────────────────────────────────
  const save = (run, set) => { Object.assign(run, set); return runs().updateOne({ _id: run._id }, { $set: structuredClone(set) }); };
  async function step(run, id, state, info) {
    const steps = run.steps.filter((s) => s.id !== id);
    steps.push({ id, state, at: at(), ...(info === undefined ? {} : { info }) });
    await save(run, { steps });
  }
  /** Exécute une étape en la journalisant ; l'erreur remonte avec son code. */
  async function during(run, id, fn) {
    await step(run, id, 'running');
    try {
      const info = await fn();
      await step(run, id, info?.skipped ? 'skipped' : 'ok', info);
      return info;
    } catch (e) {
      await step(run, id, 'error', { code: e.code ?? 'error', ...(e.detail === undefined ? {} : { detail: e.detail }) });
      throw e;
    }
  }
  async function waitTask(p, t, node, upid) {
    if (!upid) throw new RunError('TASK_UNKNOWN');
    for (const end = cfg.now() + cfg.taskTimeoutMs; cfg.now() < end; await cfg.sleep(cfg.pollMs)) {
      const s = await call(p, 'proxmox_ve_get_task', { instanceId: t.proxmoxInstanceId, node, upid });
      if (s.status !== 'stopped') continue;
      if (s.exitstatus === 'OK' || String(s.exitstatus ?? '').startsWith('WARNINGS')) return;
      throw new RunError('TASK_FAILED', String(s.exitstatus ?? '').slice(0, 200));
    }
    throw new RunError('TIMEOUT');
  }
  const guestArgs = (t, run) => ({ instanceId: t.proxmoxInstanceId, node: run.node, type: t.type, vmid: t.vmid });

  async function emit(run, type, severity, extra = {}) {
    let instanceId;
    try { instanceId = (await ctx.instancesIndex?.list())?.find((i) => i.moduleId === ctx.moduleId)?.id; } catch { /* événement sans instance */ }
    ctx.events.emit(`safe-updates.${type}`, { runId: run._id, entityId: run.targetId, name: run.targetName, ...extra }, { instanceId, severity, persist: true });
  }

  // ── Mise à jour ─────────────────────────────────────────────────────────────────────────────
  async function update(p, t, run) {
    const { instanceId, scope } = { instanceId: t.linuxInstanceId, scope: run.scope };
    const baseline = await during(run, 'baseline', async () => {
      const guest = await findGuest(p, t);
      await save(run, { node: guest.node, wasRunning: guest.status === 'running' });
      const host = await hostStatus(p, t);
      if (host.status === 'down' || host.error) throw new RunError('HOST_UNREACHABLE');
      const u = await call(p, 'linux_host_monitor_check_available_updates', { instanceId, limit: 500, fresh: true });
      if (u.status === 'running') throw new RunError('update_in_progress');
      if (scope === 'security' && u.securityKnown === false) throw new RunError('SECURITY_UNKNOWN');
      // `security` est la liste des paquets concernés (bornée par `limit`), `total` un nombre.
      return { pending: (scope === 'security' ? u.security?.length : u.total) ?? 0, uptimeSec: host.uptimeSec ?? null, failed: host.failedServices ?? [] };
    });
    if (!baseline.pending) return 'nothing';

    await during(run, 'snapshot', async () => {
      const name = `olo-${at().replace(/\D/g, '').slice(0, 14)}`;
      const r = await call(p, 'proxmox_ve_create_snapshot', { ...guestArgs(t, run), name, description: 'OlogicOS safe update' });
      await save(run, { snapshot: { name, ready: false } });
      await waitTask(p, t, run.node, r.upid);
      await save(run, { snapshot: { name, ready: true } });
      return { name };
    });

    let maintenanceId = null;
    await during(run, 'maintenance', async () => {
      try {
        const m = await call(p, 'incident_center_create_maintenance', {
          targetModule: 'linux-host-monitor', targetInstanceId: instanceId, durationMinutes: cfg.maintenanceMin, reason: `Safe update: ${run.targetName}`.slice(0, 200),
        });
        maintenanceId = m.maintenanceId;
        return undefined;
      } catch (e) { return { skipped: true, code: e.code ?? 'error' }; } // sans Centre d'incidents, on met à jour quand même
    });

    try {
      let rebootedAt = null;
      await during(run, 'update', async () => {
        // Passé ce point, l'hôte peut avoir changé : un échec propose le retour arrière.
        await save(run, { changed: true });
        let r = await call(p, `linux_host_monitor_apply_${scope === 'security' ? 'security' : 'all'}_updates`, { instanceId, confirm: true });
        if (r.status === 'nothing_to_do') return { skipped: true };
        const end = cfg.now() + cfg.updateTimeoutMs;
        const { runId } = r;
        while (r.status === 'running') {
          if (cfg.now() >= end) throw new RunError('TIMEOUT');
          await cfg.sleep(cfg.pollMs);
          r = await call(p, 'linux_host_monitor_get_update_run', { instanceId, runId });
        }
        if (r.status === 'unknown') throw new RunError('UPDATE_LOST');
        if (!r.ok) throw new RunError('UPDATE_FAILED', String(r.tail ?? r.error ?? `exit ${r.code}`).slice(-2000));
        return { packages: r.packages };
      });

      await during(run, 'reboot', async () => {
        const host = await hostStatus(p, t);
        if (!host.rebootRequired) return { skipped: true };
        if (!run.reboot) return { skipped: true, pending: true };
        rebootedAt = cfg.now();
        await call(p, 'linux_host_monitor_reboot_host', { instanceId, confirmHostname: host.hostname });
        return undefined;
      });

      await during(run, 'health', async () => {
        await cfg.sleep(cfg.settleMs);
        const end = cfg.now() + cfg.bootTimeoutMs;
        for (;;) {
          let host = null;
          try { host = await hostStatus(p, t); } catch (e) { if (!rebootedAt) throw e; }
          const up = host && host.status !== 'down' && !host.error;
          // Redémarrage effectif : l'uptime est plus court que le temps écoulé depuis la demande.
          const rebooted = !rebootedAt || (up && host.uptimeSec != null && host.uptimeSec <= (cfg.now() - rebootedAt) / 1000 + 30);
          if (up && rebooted) {
            const failed = (host.failedServices ?? []).filter((s) => !baseline.failed.includes(s));
            if (failed.length) throw new RunError('SERVICES_FAILED', failed.slice(0, 20));
            return undefined;
          }
          if (!rebootedAt) throw new RunError('HOST_UNREACHABLE');
          if (cfg.now() >= end) throw new RunError('HOST_NOT_BACK');
          await cfg.sleep(cfg.pollMs);
        }
      });
      return 'success';
    } finally {
      if (maintenanceId) {
        try { await call(p, 'incident_center_end_maintenance', { maintenanceId }); } catch (e) { ctx.logger?.warn?.({ code: e.code }, 'safe-updates : fenêtre de maintenance non close (elle expirera)'); }
      }
    }
  }

  // ── Retour arrière / suppression de l'instantané ────────────────────────────────────────────
  async function rollback(p, t, run) {
    await during(run, 'rollback', async () => {
      const r = await call(p, 'proxmox_ve_rollback_snapshot', { ...guestArgs(t, run), name: run.snapshot.name });
      await waitTask(p, t, run.node, r.upid);
    });
    // L'instantané est pris sans la RAM : un invité qui tournait revient éteint.
    await during(run, 'restart', async () => {
      if (!run.wasRunning) return { skipped: true };
      if ((await findGuest(p, t)).status === 'running') return { skipped: true };
      const r = await call(p, 'proxmox_ve_guest_power', { ...guestArgs(t, run), action: 'start' });
      await waitTask(p, t, run.node, r.upid);
      return undefined;
    });
  }

  /** Un seul traitement à la fois par machine (invité Proxmox ou hôte Linux). */
  function lock(t) {
    const keys = [`p:${t.proxmoxInstanceId}:${t.vmid}`, `l:${t.linuxInstanceId}`];
    if (keys.some((k) => locks.has(k))) throw new RunError('BUSY');
    keys.forEach((k) => locks.add(k));
    return () => keys.forEach((k) => locks.delete(k));
  }

  /** Lance en arrière-plan : `{ run, done }`. */
  async function start(principal, { targetId, scope, reboot }, by) {
    if (!SCOPES.includes(scope)) throw new RunError('invalid_scope');
    const t = await targetFor(principal, targetId);
    const release = lock(t);
    let run;
    try {
      run = {
        _id: randomUUID(), targetId: t._id, targetName: t.name, scope, reboot: reboot === true, status: 'running', node: t.node,
        by: by ?? null, startedAt: at(), finishedAt: null, snapshot: null, changed: false, error: null, steps: [],
      };
      await runs().insertOne(structuredClone(run));
    } catch (e) { release(); throw e; }
    const done = (async () => {
      try {
        const status = await update(principal, t, run);
        await save(run, { status, finishedAt: at() });
        if (status === 'success') await emit(run, 'run-succeeded', 'info');
      } catch (e) {
        // `aborted` : rien n'a été modifié sur la machine.
        await save(run, { status: run.changed ? 'failed' : 'aborted', error: e.code ?? 'error', finishedAt: at() });
        await emit(run, 'run-failed', 'warning', { code: e.code ?? 'error' });
      } finally { release(); }
    })().catch((e) => ctx.logger?.error?.({ err: e.message }, 'safe-updates : run non enregistré'));
    return { run, done };
  }

  async function startRollback(principal, runId) {
    const run = await runFor(principal, runId);
    if (!['failed', 'interrupted'].includes(run.status) || !run.snapshot?.ready) throw new RunError('NO_ROLLBACK');
    const t = await targetFor(principal, run.targetId);
    const release = lock(t);
    const previous = run.status;
    try { await save(run, { status: 'rolling_back', error: null }); } catch (e) { release(); throw e; }
    const done = (async () => {
      try {
        await rollback(principal, t, run);
        await save(run, { status: 'rolled_back', finishedAt: at() });
        await emit(run, 'rolled-back', 'info');
      } catch (e) {
        await save(run, { status: previous, error: e.code ?? 'error', finishedAt: at() });
        await emit(run, 'run-failed', 'warning', { code: e.code ?? 'error' });
      } finally { release(); }
    })().catch((e) => ctx.logger?.error?.({ err: e.message }, 'safe-updates : retour arrière non enregistré'));
    return { run, done };
  }

  async function deleteSnapshot(principal, runId) {
    const run = await runFor(principal, runId);
    if (ACTIVE.includes(run.status) || !run.snapshot) throw new RunError('NO_SNAPSHOT');
    const t = await targetFor(principal, run.targetId);
    const release = lock(t);
    try {
      const r = await call(principal, 'proxmox_ve_delete_snapshot', { ...guestArgs(t, run), name: run.snapshot.name });
      await waitTask(principal, t, run.node, r.upid);
      await save(run, { snapshot: null });
    } finally { release(); }
    return run;
  }

  async function listRuns(principal, limit = 30) {
    const ids = (await visibleTargets(principal)).map((t) => t._id);
    return runs().find({ targetId: { $in: ids } }, { sort: { startedAt: -1 }, limit }).toArray();
  }

  /** Au démarrage : le suivi vivait en mémoire, aucune reprise automatique. */
  const markInterrupted = () => runs().updateMany({ status: { $in: ACTIVE } }, { $set: { status: 'interrupted', finishedAt: at() } });

  return { createTarget, removeTarget, visibleTargets, start, startRollback, deleteSnapshot, listRuns, getRun: runFor, markInterrupted };
}
