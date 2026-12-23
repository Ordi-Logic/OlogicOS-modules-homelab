// Routes sous /api/modules/netbird. Lecture : tout compte autorisé sur le module. Écriture : admin|operator. Comptes, jetons,
// serveur et installation sur une machine déclarée : admin (la fédération SSH/Docker ne filtre pas par utilisateur).
import { NbError, normUrl } from './validate.js';
import { createClient } from './client.js';
import { RESOURCES, operate } from './resources.js';
import { collect, pickPeer } from './collect.js';
import { stateOf, loadLatest, loadActions, record } from './state.js';
import { listHosts } from './hosts.js';
import { enroll } from './enroll.js';
import { prepareMasterAccess, createSiteGateway } from './satellite.js';
import * as Dep from './deploy.js';

const MASK = '********';
const str = (max = 255) => ({ type: 'string', maxLength: max });
const idParams = { type: 'object', required: ['id'], properties: { id: str(64) } };
const ridParams = { type: 'object', required: ['id', 'rid'], properties: { id: str(64), rid: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' } } };
const parentQuery = { type: 'object', additionalProperties: false, properties: { parent: str(64) } };
const body = (properties, required = []) => ({ type: 'object', required, additionalProperties: false, properties });

const BAD = /^(invalid_|weak_password|NOT_DEPLOYED|INVALID_TARGET)/;
const CONFLICTS = new Set(['CONFLICT', 'ALREADY_DEPLOYED', 'ALREADY_ENROLLED', 'ALREADY_SETUP', 'DEPLOY_IN_PROGRESS', 'PORT_IN_USE']);
/** Code seulement, jamais de message distant ni de secret. */
export function toHttp(e) {
  if (!(e instanceof NbError)) return e;
  const statusCode = BAD.test(e.code) ? 400 : ['NOT_FOUND', 'HOST_NOT_FOUND'].includes(e.code) ? 404 : CONFLICTS.has(e.code) ? 409 : e.code === 'RATE_LIMIT' ? 429 : 502;
  return Object.assign(new Error(e.code), { statusCode });
}

export async function createRoutes(ctx) {
  const { router, getInstance } = ctx;
  const act = { preHandler: router.requireRole('admin', 'operator') };
  const adm = { preHandler: router.requireRole('admin') };
  const userOf = (req) => req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
  // getInstance d'abord : 404 si l'instance n'appartient pas au module.
  const run = (fn) => async (req, reply) => {
    const inst = await getInstance(req.params.id);
    try { return await fn(inst, req, reply); } catch (e) { throw toHttp(e); }
  };
  const withApi = (fn) => run((inst, req, reply) => fn(createClient(inst.config, ctx), inst, req, reply));

  router.get('/instances/:id/latest', { schema: { params: idParams } }, run(async (inst) => ({ instanceId: inst.id, snapshot: await loadLatest(ctx, inst.id) })));
  router.post('/instances/:id/refresh', { schema: { params: idParams }, ...act }, run(async (inst) => {
    if (!inst.enabled) throw Object.assign(new Error('INSTANCE_DISABLED'), { statusCode: 409 });
    const r = await collect(inst, ctx);
    return { status: r.status, snapshot: stateOf(inst.id).snapshot };
  }));
  router.get('/instances/:id/actions', { schema: { params: idParams }, ...act }, run(async (inst) => ({ actions: await loadActions(ctx, inst.id) })));

  // ── Ressources NetBird ────────────────────────────────────────────────────
  for (const [name, def] of Object.entries(RESOURCES)) {
    const read = def.admin ? adm : {};
    const write = def.admin ? adm : act;
    const base = `/instances/:id/r/${name}`;
    const parentOf = (req) => req.query?.parent;
    const done = async (inst, req, op, result) => { await record(ctx, inst.id, userOf(req), `${name}.${op}`, req.params.rid ?? result?.id ?? result?.name ?? ''); return result; };
    router.get(base, { schema: { params: idParams, querystring: parentQuery }, ...read }, withApi(async (api, inst, req) => {
      const items = await operate(api, name, 'list', { parent: parentOf(req) });
      return { items: name === 'peers' ? (items ?? []).map((p) => ({ ...pickPeer(p), raw: { ssh_enabled: p.ssh_enabled, login_expiration_enabled: p.login_expiration_enabled, inactivity_expiration_enabled: p.inactivity_expiration_enabled } })) : items };
    }));
    if (def.ops.includes('create')) {
      router.post(base, { schema: { params: idParams, querystring: parentQuery, body: def.create }, ...write }, withApi(async (api, inst, req, reply) => {
        const result = await operate(api, name, 'create', { parent: parentOf(req), data: req.body });
        reply.code(201);
        return done(inst, req, 'create', result);
      }));
    }
    if (def.ops.includes('replace')) {
      router.put(base, { schema: { params: idParams, body: def.update }, ...write }, withApi(async (api, inst, req) => done(inst, req, 'update', await operate(api, name, 'replace', { data: req.body }))));
    }
    if (def.ops.includes('update')) {
      router.put(`${base}/:rid`, { schema: { params: ridParams, querystring: parentQuery, body: def.update ?? def.create }, ...write },
        withApi(async (api, inst, req) => done(inst, req, 'update', await operate(api, name, 'update', { parent: parentOf(req), id: req.params.rid, data: req.body }))));
    }
    if (def.ops.includes('remove')) {
      router.delete(`${base}/:rid`, { schema: { params: ridParams, querystring: parentQuery }, ...write }, withApi(async (api, inst, req) => {
        await operate(api, name, 'remove', { parent: parentOf(req), id: req.params.rid });
        await done(inst, req, 'remove', null);
        return { ok: true };
      }));
    }
  }

  // ── Enrôlement ────────────────────────────────────────────────────────────
  router.get('/instances/:id/hosts', { schema: { params: idParams }, ...adm }, run(async () => ({ hosts: await listHosts(ctx) })));
  const winSchema = body({ host: str(253), port: { type: 'integer', minimum: 1, maximum: 65535 }, username: str(), password: str(512), useSsl: { type: 'boolean' }, allowInsecureCert: { type: 'boolean' }, certSha256: str(95) }, ['host', 'username', 'password']);
  router.post('/instances/:id/enroll', {
    schema: { params: idParams, body: body({ method: { enum: ['ssh', 'docker', 'windows', 'manual'] }, hostRef: str(64), windows: winSchema, hostname: str(63), groups: { type: 'array', maxItems: 20, items: str(64) } }, ['method']) },
    ...act,
  }, withApi(async (api, inst, req) => {
    if (['ssh', 'docker'].includes(req.body.method) && req.currentUser?.role !== 'admin') throw Object.assign(new Error('FORBIDDEN'), { statusCode: 403 });
    const r = await enroll(ctx, api, req.body);
    await record(ctx, inst.id, userOf(req), `enroll.${r.method}`, r.host ?? req.body.hostname ?? '');
    return r;
  }));

  // ── Satellites ────────────────────────────────────────────────────────────
  router.post('/instances/:id/satellite/master-access', { schema: { params: idParams, body: body({ port: { type: 'integer', minimum: 1, maximum: 65535 } }) }, ...adm }, withApi(async (api, inst, req) => {
    const r = await prepareMasterAccess(api, req.body ?? {});
    await record(ctx, inst.id, userOf(req), 'satellite.master-access', String(r.port));
    return r;
  }));
  router.post('/instances/:id/satellite/gateway', { schema: { params: idParams, body: body({ name: str(40), peerId: str(64), cidr: str(18) }, ['name', 'peerId', 'cidr']) }, ...adm }, withApi(async (api, inst, req) => {
    const r = await createSiteGateway(api, req.body);
    await record(ctx, inst.id, userOf(req), 'satellite.gateway', req.body.name);
    return r;
  }));

  // ── Serveur auto-hébergé ──────────────────────────────────────────────────
  router.get('/instances/:id/server', { schema: { params: idParams }, ...adm }, run(async (inst) => {
    const deploy = Dep.publicState(Dep.deployState(inst.id));
    const mode = inst.config.mode === 'deploy' ? 'deploy' : 'existing';
    if (!Dep.stackOf(inst)) return { mode, deployed: false, deploy };
    return { mode, deployed: true, deploy, ...(await Dep.serverStatus(ctx, inst)) };
  }));
  router.post('/instances/:id/server/deploy', {
    schema: { params: idParams, body: body({ domain: str(253), email: str(254), tls: { enum: ['traefik', 'external'] }, trustedProxy: str(45), bind: { enum: ['127.0.0.1', '0.0.0.0'] }, ownerName: str(80), ownerEmail: str(254), ownerPassword: str(72), confirm: { const: true } }, ['domain', 'email', 'ownerEmail', 'ownerPassword', 'confirm']) },
    ...adm,
  }, run(async (inst, req, reply) => {
    const { ownerName, ownerEmail, ownerPassword, confirm: _c, ...input } = req.body;
    const state = await Dep.startDeploy(ctx, inst, input, { email: ownerEmail, name: ownerName, password: ownerPassword });
    await record(ctx, inst.id, userOf(req), 'server.deploy', input.domain);
    reply.code(202);
    return { deploy: state };
  }));
  router.post('/instances/:id/server/upgrade', { schema: { params: idParams, body: body({ server: str(12), dashboard: str(12), confirm: { const: true } }, ['confirm']) }, ...adm }, run(async (inst, req) => {
    const versions = await Dep.upgrade(ctx, inst, req.body);
    await record(ctx, inst.id, userOf(req), 'server.upgrade', versions.server);
    return { versions };
  }));
  router.post('/instances/:id/server/backup', { schema: { params: idParams }, ...adm }, run(async (inst, req) => {
    const r = await Dep.backup(ctx, inst);
    await record(ctx, inst.id, userOf(req), 'server.backup', r.file);
    return r;
  }));
  router.get('/instances/:id/server/logs', { schema: { params: idParams, querystring: { type: 'object', required: ['service'], properties: { service: str(32), tail: { type: 'integer', minimum: 1, maximum: 1000 } } } }, ...adm },
    run(async (inst, req) => ({ logs: await Dep.serverLogs(ctx, inst, req.query.service, req.query.tail) })));

  // ── Test de connexion (formulaire non enregistré) ─────────────────────────
  router.post('/test-connection', { schema: { body: body({ serverUrl: str(300), apiToken: str(4096), instanceId: str(64) }) }, ...act }, async (req) => {
    let { apiToken } = req.body;
    try {
      const serverUrl = normUrl(req.body.serverUrl);
      // Le jeton enregistré n'est réutilisé que si l'URL n'a pas changé.
      if ((!apiToken || apiToken === MASK) && req.body.instanceId) {
        const inst = await getInstance(req.body.instanceId);
        apiToken = normUrl(inst.config.serverUrl) === serverUrl ? inst.config.apiToken : undefined;
      }
      const peers = await createClient({ serverUrl, apiToken }, ctx).get('peers');
      return { ok: Array.isArray(peers), peers: Array.isArray(peers) ? peers.length : 0 };
    } catch (e) {
      if (!(e instanceof NbError)) throw e;
      return { ok: false, error: e.code };
    }
  });
}
