// ctx.instance est résolu et autorisé par le cœur. Erreurs exposées : codes seulement. Aucun secret (clé de configuration, jeton,
// invitation) n'est renvoyé à l'IA.
import { NbError } from './validate.js';
import { createClient } from './client.js';
import { RESOURCES, operate, redacted } from './resources.js';
import { collect, pickPeer } from './collect.js';
import { stateOf, record } from './state.js';
import { listHosts } from './hosts.js';
import { enroll } from './enroll.js';
import { prepareMasterAccess, createSiteGateway } from './satellite.js';
import * as Dep from './deploy.js';

/** Liste bornée pour l'IA : `total` et `truncated` signalent la coupure. */
const page = (key, items, limit) => {
  const n = Math.min(Math.max(Number(limit) || 200, 1), 2000);
  return { [key]: items.slice(0, n), total: items.length, truncated: items.length > n };
};
const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e instanceof NbError ? e.code : 'error'); } };
const api = (ctx) => createClient(ctx.instance.config, ctx);
const user = (ctx) => (ctx.principal?.id ? String(ctx.principal.id) : 'mcp');
const done = async (ctx, op, target, result) => { await record(ctx, ctx.instance.id, user(ctx), op, target); return { instanceId: ctx.instance.id, result }; };
const open = (name) => { if (!RESOURCES[name] || RESOURCES[name].admin) throw new NbError('invalid_resource'); return name; };

export const getStatus = (_a, ctx) => guard(async () => {
  await collect(ctx.instance, ctx);
  const s = stateOf(ctx.instance.id).snapshot;
  return {
    instanceId: ctx.instance.id, name: ctx.instance.name, status: s?.status ?? 'unknown', error: s?.error ?? null, serverUrl: s?.serverUrl ?? null,
    counts: s?.counts ?? null, gateways: s?.gateways ?? [], openPolicy: s?.openPolicy ?? false, unavailable: s?.unavailable ?? [],
  };
});

export const list = (a, ctx) => guard(async () => {
  const items = await operate(api(ctx), open(a.resource), 'list', { parent: a.parent });
  return { instanceId: ctx.instance.id, resource: a.resource, ...page('items', a.resource === 'peers' ? items.map(pickPeer) : items, a.limit) };
});

export const save = (a, ctx) => guard(async () => {
  const name = open(a.resource);
  const op = RESOURCES[name].ops.includes('replace') ? 'replace' : a.id ? 'update' : 'create';
  const result = await operate(api(ctx), name, op, { parent: a.parent, id: a.id, data: a.data });
  return done(ctx, `${name}.${op}`, a.id ?? result?.id, redacted(name, result));
});

export const remove = (a, ctx) => guard(async () => {
  const name = open(a.resource);
  await operate(api(ctx), name, 'remove', { parent: a.parent, id: a.id });
  return done(ctx, `${name}.remove`, a.id, { removed: true });
});

export const listUsers = (a, ctx) => guard(async () => ({ instanceId: ctx.instance.id, ...page('items', await operate(api(ctx), a.resource, 'list', { parent: a.parent }), a.limit) }));

export const saveUser = (a, ctx) => guard(async () => {
  const op = a.remove ? 'remove' : a.id ? 'update' : 'create';
  const result = await operate(api(ctx), a.resource, op, { parent: a.parent, id: a.id, data: a.data });
  return done(ctx, `${a.resource}.${op}`, a.id ?? result?.id, op === 'remove' ? { removed: true } : redacted(a.resource, result));
});

export const getHosts = (_a, ctx) => guard(async () => ({ hosts: await listHosts(ctx) }));

export const enrollPeer = (a, ctx) => guard(async () => {
  const windows = a.method === 'windows' ? { host: a.windowsHost, username: a.windowsUsername, password: a.windowsPassword, port: a.windowsPort, useSsl: a.windowsUseSsl, allowInsecureCert: a.windowsAllowInsecureCert } : undefined;
  const r = await enroll(ctx, api(ctx), { method: a.method, hostRef: a.hostRef, hostname: a.hostname, groups: a.groups, windows });
  return done(ctx, `enroll.${r.method}`, r.host, r);
});

export const masterAccess = (a, ctx) => guard(async () => done(ctx, 'satellite.master-access', a.port ?? '', await prepareMasterAccess(api(ctx), { port: a.port })));
export const siteGateway = (a, ctx) => guard(async () => done(ctx, 'satellite.gateway', a.name, await createSiteGateway(api(ctx), a)));

export const serverStatus = (_a, ctx) => guard(async () => ({
  instanceId: ctx.instance.id, deploy: Dep.publicState(Dep.deployState(ctx.instance.id)),
  ...(Dep.stackOf(ctx.instance) ? { deployed: true, ...(await Dep.serverStatus(ctx, ctx.instance)) } : { deployed: false }),
}));

export const deployServer = (a, ctx) => guard(async () => {
  const state = await Dep.startDeploy(ctx, ctx.instance, a, { email: a.ownerEmail, name: a.ownerName, password: a.ownerPassword });
  return done(ctx, 'server.deploy', a.domain, state);
});
