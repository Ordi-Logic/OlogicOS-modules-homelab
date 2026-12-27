// getInstance résout et autorise (404 si étrangère) ; les erreurs exposées sont des codes seulement.
import { createAdapter, describe, MASK, PROVIDERS } from './providers/index.js';
import { DnsError } from './errors.js';
import { TYPES } from './records.js';
import { loadActions, load } from './state.js';
import { runDdns } from './ddns.js';
import * as S from './service.js';

const str = (max = 255) => ({ type: 'string', maxLength: max });
const params = { type: 'object', required: ['id'], properties: { id: str(64) } };
const zoneParams = { type: 'object', required: ['id', 'zone'], properties: { id: str(64), zone: str(253) } };
const recordBody = {
  type: 'object', required: ['type', 'name', 'values'], additionalProperties: false,
  properties: { type: { enum: TYPES }, name: str(255), values: { type: 'array', minItems: 1, maxItems: 20, items: str(2048) }, ttl: { type: 'integer', minimum: 1, maximum: 86400 }, proxied: { type: 'boolean' } },
};
const CONFIG_KEYS = [...new Set(Object.values(PROVIDERS).flatMap((p) => [...p.fields, ...p.secrets])), 'ddnsRecords'];
const SECRETS = new Set(Object.values(PROVIDERS).flatMap((p) => p.secrets));

const STATUS = { NOT_FOUND: 404, FORBIDDEN: 403, RATE_LIMIT: 429, duplicate_record: 409, conflict: 409, read_only: 409 };
const BAD = /^(invalid_|unsupported$|no_records$)/;
const toHttp = (e) => (e instanceof DnsError ? Object.assign(new Error(e.code), { statusCode: STATUS[e.code] ?? (BAD.test(e.code) ? 400 : 502) }) : e);

export async function createRoutes(ctx) {
  const { router, getInstance } = ctx;
  const act = { preHandler: router.requireRole('admin', 'operator') };
  const userOf = (req) => req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
  const run = (fn) => async (req) => {
    const inst = await getInstance(req.params.id);
    try { return await fn(inst, req, () => S.adapterFor(inst, ctx)); } catch (e) { throw toHttp(e); }
  };

  router.get('/instances/:id/latest', { schema: { params } }, run((inst) => S.status(inst, ctx)));
  router.post('/instances/:id/refresh', { schema: { params }, ...act }, run(async (inst) => {
    if (!inst.enabled) throw Object.assign(new Error('instance_disabled'), { statusCode: 409 });
    await S.collect(inst, ctx, { force: true });
    return S.status(inst, ctx);
  }));
  router.get('/instances/:id/actions', { schema: { params } }, run(async (inst) => ({ actions: await loadActions(ctx, inst.id) })));
  router.get('/instances/:id/zones', { schema: { params } }, run(async (inst, req, api) => ({ zones: await api().listZones() })));
  router.get('/instances/:id/zones/:zone/records', { schema: { params: zoneParams } }, run((inst, req, api) => S.listRecords(api(), req.params.zone)));
  router.post('/instances/:id/zones/:zone/records', { schema: { params: zoneParams, body: recordBody }, ...act },
    run((inst, req, api) => S.changeRecord(inst, ctx, api(), userOf(req), 'create', req.params.zone, req.body)));
  router.put('/instances/:id/zones/:zone/records', { schema: { params: zoneParams, body: recordBody }, ...act },
    run((inst, req, api) => S.changeRecord(inst, ctx, api(), userOf(req), 'update', req.params.zone, req.body)));
  router.delete('/instances/:id/zones/:zone/records', { schema: { params: zoneParams, querystring: { type: 'object', required: ['name', 'type'], properties: { name: str(255), type: { enum: TYPES } } } }, ...act },
    run((inst, req, api) => S.changeRecord(inst, ctx, api(), userOf(req), 'delete', req.params.zone, req.query)));

  router.get('/instances/:id/ddns', { schema: { params } }, run(async (inst) => ({ enabled: inst.config.ddnsEnabled === true, last: await load(ctx, inst.id, 'ddns') })));
  router.post('/instances/:id/ddns/run', { schema: { params, body: { type: 'object', additionalProperties: false, properties: { dryRun: { type: 'boolean' } } } }, ...act },
    run((inst, req, api) => (req.body?.dryRun ? runDdns(inst, ctx, api(), { dryRun: true }) : S.runDdnsNow(inst, ctx, api(), userOf(req)))));

  // admin uniquement : fait contacter un fournisseur avec des identifiants saisis.
  // Un secret stocké n'est réutilisé que pour le MÊME fournisseur (et le même environnement easyDNS).
  router.post('/test-connection', {
    preHandler: router.requireRole('admin'),
    schema: { body: { type: 'object', required: ['provider'], additionalProperties: false, properties: { instanceId: str(64), provider: { enum: Object.keys(PROVIDERS) }, easydnsSandbox: { type: 'boolean' }, ...Object.fromEntries(CONFIG_KEYS.map((k) => [k, str(k === 'googleServiceAccount' ? 16_384 : 2048)])) } } },
  }, async (req) => {
    const { instanceId, ...cfg } = req.body;
    try {
      const stored = instanceId ? (await getInstance(instanceId)).config : null;
      const sameTarget = stored && stored.provider === cfg.provider && (stored.easydnsSandbox === true) === (cfg.easydnsSandbox === true);
      for (const k of describe(cfg.provider).secrets) if (SECRETS.has(k) && (!cfg[k] || cfg[k] === MASK)) cfg[k] = sameTarget ? stored[k] : '';
      const api = createAdapter(cfg, ctx, { key: `test:${instanceId ?? 'new'}`, timeoutMs: 10_000 });
      const { zones, unverified = false } = await api.test();
      return { ok: true, unverified, zoneCount: zones.length, zones: zones.slice(0, 5).map((z) => String(z).slice(0, 253)) };
    } catch (e) { return { ok: false, error: e instanceof DnsError ? e.code : 'error' }; }
  });
}
