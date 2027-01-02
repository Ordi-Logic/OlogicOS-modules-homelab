// ctx.instance est résolu et autorisé par le cœur (secret déchiffré, jamais renvoyé).
// Les erreurs exposées sont des codes : aucun secret dans les messages.
import { createClient } from './client.js';
import { collect } from './collect.js';
import { stateOf, loadLatest, audit, noteAction } from './state.js';
import * as A from './actions.js';
import * as U from './updates.js';
import * as G from './upgrade.js';
import * as H from './hardware.js';
import * as P from './provision.js';
import * as V from './validate.js';
import { MCP_POWER_ACTIONS } from './validate.js';

const api = (ctx) => createClient(ctx.instance.config, ctx, { signal: ctx.signal });
const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code ?? 'error'); } };

async function fresh(ctx, force = false) {
  const st = stateOf(ctx.instance.id);
  if (force && st.running) await st.running;
  if (force || !st.snapshot || Date.now() - st.lastAt > 60_000) await collect(ctx.instance, ctx, { signal: ctx.signal, force: true });
  return (await loadLatest(ctx, ctx.instance.id)) ?? null;
}

export const getClusterSummary = (_args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, name: ctx.instance.name, ...A.summarize(await fresh(ctx)) }));

export const listGuests = (args, ctx) => guard(async () => {
  const s = await fresh(ctx, args.fresh === true);
  // Une collecte en échec garde l'ancien relevé : `fresh` ne doit pas le rendre comme actuel.
  if (args.fresh === true && stateOf(ctx.instance.id).failures > 0) {
    // La cause réelle (TIMEOUT, AUTH, TLS…) : un code, jamais un message brut.
    throw Object.assign(new Error('unavailable'), { code: stateOf(ctx.instance.id).snapshot?.error ?? 'UNAVAILABLE' });
  }
  const limit = Math.min(Number(args.limit) || 100, 500);
  const guests = (s?.guests ?? []).filter((g) => !g.template && (!args.status || g.status === args.status) && (!args.node || g.node === args.node));
  return {
    instanceId: ctx.instance.id, total: guests.length,
    guests: guests.slice(0, limit).map(({ vmid, name, node, type, status, cpuPct, memPct, maxMemB, uptimeSec, tags }) => ({ vmid, name, node, type, status, cpuPct, memPct, maxMemB, uptimeSec, tags })),
  };
});

export const listTasks = (args, ctx) => guard(async () => {
  const s = await fresh(ctx);
  const tasks = (s?.tasks ?? []).filter((t) => !args.errorsOnly || (!t.ok && !t.running)).slice(0, Math.min(Number(args.limit) || 20, 20));
  return { instanceId: ctx.instance.id, tasks };
});

/** Statut d'une tâche Proxmox (UPID) : sans journal. Permet de suivre un snapshot ou un retour arrière. */
export const getTask = (args, ctx) => guard(async () => {
  const t = await A.taskInfo(api(ctx), args.node, args.upid);
  return { instanceId: ctx.instance.id, status: t.status, exitstatus: t.exitstatus, type: t.type };
});

export const guestPower = (args, ctx) => guard(async () => {
  if (!MCP_POWER_ACTIONS.includes(args.action)) throw Object.assign(new Error('invalid_input'), { code: 'invalid_input' });
  noteAction(ctx.instance.id, args.vmid);
  const target = `${args.type}/${args.vmid}:${args.action}`;
  try {
    const r = await A.power(api(ctx), args.node, args.type, args.vmid, args.action);
    await audit(ctx, ctx.instance, 'mcp.power', target, 'ok');
    return { instanceId: ctx.instance.id, ...r };
  } catch (e) { await audit(ctx, ctx.instance, 'mcp.power', target, e.code ?? 'error'); throw e; }
});

export const nodePower = (args, ctx) => guard(async () => {
  const target = `${args.node}:shutdown`;
  try {
    const r = await A.shutdownNode(api(ctx), args.node);
    await audit(ctx, ctx.instance, 'mcp.node.power', target, 'ok');
    return { instanceId: ctx.instance.id, ...r };
  } catch (e) { await audit(ctx, ctx.instance, 'mcp.node.power', target, e.code ?? 'error'); throw e; }
});

export const createSnapshot = (args, ctx) => guard(async () => {
  const target = `${args.type}/${args.vmid}:${args.name}`;
  try {
    const r = await A.createSnapshot(api(ctx), args.node, args.type, args.vmid, args.name, args.description);
    await audit(ctx, ctx.instance, 'mcp.snapshot.create', target, 'ok');
    return { instanceId: ctx.instance.id, ...r };
  } catch (e) { await audit(ctx, ctx.instance, 'mcp.snapshot.create', target, e.code ?? 'error'); throw e; }
});

export const listSnapshots = (args, ctx) => guard(async () => {
  const snapshots = await A.listSnapshots(api(ctx), args.node, args.type, args.vmid);
  return { instanceId: ctx.instance.id, vmid: args.vmid, total: snapshots.length, snapshots: snapshots.slice(0, 100) };
});

/** Restauration / suppression : le snapshot doit exister sous ce nom exact avant tout appel mutant. */
const onSnapshot = (action, fn) => (args, ctx) => guard(async () => {
  const target = `${args.type}/${args.vmid}:${args.name}`;
  try {
    V.checkSnapName(args.name);
    const client = api(ctx);
    const found = (await A.listSnapshots(client, args.node, args.type, args.vmid)).some((s) => s.name === args.name);
    if (!found) throw new A.ProxError('NOT_FOUND');
    const r = await fn(client, args, ctx);
    await audit(ctx, ctx.instance, action, target, 'ok');
    return { instanceId: ctx.instance.id, ...r };
  } catch (e) { await audit(ctx, ctx.instance, action, target, e.code ?? 'error'); throw e; }
});

export const rollbackSnapshot = onSnapshot('mcp.snapshot.rollback', (client, args, ctx) => {
  noteAction(ctx.instance.id, args.vmid); // un retour arrière peut arrêter l'invité : pas d'alerte « arrêt inattendu »
  return A.rollbackSnapshot(client, args.node, args.type, args.vmid, args.name);
});
export const deleteSnapshot = onSnapshot('mcp.snapshot.delete', (client, args) => A.deleteSnapshot(client, args.node, args.type, args.vmid, args.name));

export const listUpdates = (args, ctx) => guard(async () => {
  const s = await fresh(ctx); // déclenche la première lecture des mises à jour si besoin
  const all = await U.loadUpdates(ctx, ctx.instance.id);
  const names = [...new Set([...(s?.nodes ?? []).map((n) => n.name), ...Object.keys(all)])].filter((n) => !args.node || n === args.node);
  const max = Math.min(Math.max(Number(args.limit) || 500, 1), 2000); // paquets par nœud ; `count` reste le total
  return {
    instanceId: ctx.instance.id, installConfigured: G.sshConfigured(ctx.instance.config),
    nodes: names.map((n) => ({ node: n, checkedAt: all[n]?.checkedAt ?? null, error: all[n]?.error ?? null, count: all[n]?.checkedAt ? all[n].packages.length : null, packages: (all[n]?.packages ?? []).slice(0, max), truncated: (all[n]?.packages?.length ?? 0) > max })),
  };
});

export const getUpdateStatus = (args, ctx) => guard(async () => {
  const r = await G.installStatus(ctx, ctx.instance, args.node);
  return { instanceId: ctx.instance.id, ...r, log: r.log.slice(-6000) };
});

const audited = (action, fn) => (args, ctx) => guard(async () => {
  try {
    const r = await fn(args, ctx);
    await audit(ctx, ctx.instance, action, args.node, 'ok');
    return { instanceId: ctx.instance.id, ...r };
  } catch (e) { await audit(ctx, ctx.instance, action, args.node, e.code ?? 'error'); throw e; }
});

export const refreshUpdates = audited('mcp.updates.refresh', (args, ctx) => U.refreshNode(api(ctx), ctx, ctx.instance, args.node, { waitMs: 25_000 }));
export const installUpdates = audited('mcp.updates.install', (args, ctx) => G.startInstall(ctx, ctx.instance, args.node));

/** Faits de topologie (factsVersion 1) : nœuds (hyperviseurs) et invités. Les MAC/IP sont rattachés ensuite par ARP côté network-topology. */
export const getTopologyFacts = (_a, ctx) => guard(async () => {
  const s = await fresh(ctx);
  const host = String(ctx.instance.config?.host ?? '');
  const single = (s?.nodes ?? []).length === 1 && /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const st = (x) => (x === 'online' || x === 'running' ? 'up' : x === 'offline' ? 'down' : x === 'stopped' ? 'down' : 'unknown');
  return {
    factsVersion: 1, priority: 60, ts: Date.now(),
    devices: (s?.nodes ?? []).map((n) => ({ key: `node:${n.name}`, role: 'hypervisor', name: n.name, macs: [], ips: single ? [host] : [], status: st(n.status), meta: { cluster: ctx.instance.name } })),
    guests: (s?.guests ?? []).filter((g) => !g.template).slice(0, 1000).map((g) => ({ hostKey: `node:${g.node}`, vmid: g.vmid, type: g.type, name: g.name, macs: [], ips: [], status: st(g.status) })),
  };
});

// ── Création, modification, suppression ─────────────────────────────────────────────────────────
/** Arguments propres à l'action : sans la cible ni les champs ajoutés par le cœur. */
const fields = (args, ...drop) => Object.fromEntries(Object.entries(args).filter(([k, v]) => v !== undefined && !['instanceId', 'instanceIds', 'node', 'type', 'vmid', ...drop].includes(k)));

const mutation = (action, target, fn) => (args, ctx) => guard(async () => {
  const label = target(args);
  try {
    const r = await fn(api(ctx), args, ctx);
    await audit(ctx, ctx.instance, action, label, 'ok');
    return { instanceId: ctx.instance.id, ...r };
  } catch (e) { await audit(ctx, ctx.instance, action, label, e.code ?? 'error'); throw e; }
});
const guestLabel = (a) => `${a.type}/${a.vmid}`;

export const getCreateOptions = (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, ...await P.createOptions(api(ctx), args.node) }));
export const getGuestConfig = (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, vmid: args.vmid, ...await A.getConfig(api(ctx), args.node, args.type, args.vmid) }));

export const createContainer = mutation('mcp.lxc.create', (a) => `${a.node}:${a.hostname}`,
  (client, args) => P.createContainer(client, args.node, { ...fields(args), ...(args.vmid !== undefined ? { vmid: args.vmid } : {}) }));
export const createVm = mutation('mcp.qemu.create', (a) => `${a.node}:${a.name}`,
  (client, args) => P.createVm(client, args.node, { ...fields(args), ...(args.vmid !== undefined ? { vmid: args.vmid } : {}) }));
export const cloneGuest = mutation('mcp.clone', guestLabel,
  (client, args, ctx) => P.cloneGuest(client, ctx, ctx.instance, args.node, args.type, args.vmid, fields(args)));
export const updateGuestConfig = mutation('mcp.config.update', guestLabel,
  (client, args) => A.setConfig(client, args.node, args.type, args.vmid, fields(args)));
export const deleteGuest = mutation('mcp.guest.delete', guestLabel, (client, args, ctx) => {
  noteAction(ctx.instance.id, args.vmid);
  return P.deleteGuest(client, args.node, args.type, args.vmid, args.confirmName);
});

export const manageDisk = mutation('mcp.disk', (a) => `${guestLabel(a)}:${a.action}:${a.key ?? ''}`, (client, args) => {
  const t = [client, args.node, args.type, args.vmid];
  const rest = fields(args, 'action', 'key');
  if (args.action === 'add') return H.addDisk(...t, rest);
  if (args.action === 'resize') return H.resizeDisk(...t, args.key, rest);
  if (args.action === 'detach') return H.detachDisk(...t, args.key);
  if (args.action === 'purge') return H.purgeDisk(...t, args.key);
  if (args.action === 'cdrom') return H.setCdrom(...t, { volume: args.volume ?? null });
  throw new A.ProxError('invalid_input');
});

export const manageNetwork = mutation('mcp.net', (a) => `${guestLabel(a)}:${a.action}:${a.key ?? ''}`, (client, args) => {
  const t = [client, args.node, args.type, args.vmid];
  const rest = fields(args, 'action', 'key');
  if (args.action === 'add') return H.setNic(...t, null, rest);
  if (args.action === 'update' && args.key) return H.setNic(...t, args.key, rest);
  if (args.action === 'remove') return H.removeNic(...t, args.key);
  throw new A.ProxError('invalid_input');
});

/** Faits de sécurité (securityFacts v1) lus par le module Bouclier. Lecture seule. Mises à jour en attente par nœud (dernier relevé). */
export const getSecurityFacts = (_a, ctx) => guard(async () => {
  const s = await fresh(ctx);
  if (!s) throw Object.assign(new Error('x'), { code: 'UNAVAILABLE' });
  const all = await U.loadUpdates(ctx, ctx.instance.id);
  const host = String(ctx.instance.config?.host ?? '');
  const single = (s.nodes ?? []).length === 1 && /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  return {
    factsVersion: 1, ts: Date.now(),
    hosts: (s.nodes ?? []).map((n) => ({ key: n.name, name: n.name, ips: single ? [host] : [] })),
    weaknesses: (s.nodes ?? []).filter((n) => all[n.name]?.checkedAt && all[n.name].packages.length).map((n) => ({ kind: 'updates.pending', host: n.name, data: { count: all[n.name].packages.length }, ref: { node: n.name } })),
  };
});
