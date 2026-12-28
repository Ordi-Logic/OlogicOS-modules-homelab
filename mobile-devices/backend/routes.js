// Montées sous /api/modules/mobile-devices. Publiques : `/pair` (code à usage unique) et `/device/*` (jeton d'appareil) ; le reste exige un JWT.
import QRCode from 'qrcode';
import { pair, createPairing, authenticate } from './pairing.js';
import { applyTelemetry, telemetrySchema, deviceSchema } from './telemetry.js';
import { devices, samples, deviceOf, snapshot } from './store.js';

const uid = (u) => String(u._id ?? u.id);
/** Instances privées : propriétaire ou admin. Le cœur ne filtre pas les routes de module, c'est à faire ici. */
export const canSee = (user, inst) => user.role === 'admin' || String(inst.ownerId ?? '') === uid(user) || inst.visibility !== 'private';
export const canManage = (user, inst) => user.role === 'admin' || String(inst.ownerId ?? '') === uid(user);

export async function createRoutes(ctx) {
  const { router, getInstance } = ctx;
  const operate = router.requireRole('admin', 'operator');
  const params = { type: 'object', required: ['id'], properties: { id: { type: 'string', maxLength: 64 } } };
  const sendError = (reply, e) => {
    if (e?.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: e.code ?? 'error' });
    ctx.logger?.warn?.({ err: e?.code ?? 'error' }, 'mobile-devices: requête échouée');
    return reply.code(500).send({ error: 'error' });
  };
  const visible = async (req, check = canSee) => {
    const inst = await getInstance(req.params.id);
    if (!check(req.currentUser, inst)) throw Object.assign(new Error('not_found'), { statusCode: 404, code: 'not_found' });
    return inst;
  };

  router.post('/pairing', {
    preHandler: operate, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { body: { type: 'object', required: ['url'], additionalProperties: false, properties: { url: { type: 'string', maxLength: 300 } } } },
  }, async (req, reply) => {
    try {
      const out = await createPairing(ctx, uid(req.currentUser), req.body.url);
      return { qr: await QRCode.toDataURL(out.payload, { margin: 1, width: 320 }), expiresAt: out.expiresAt };
    } catch (e) { return sendError(reply, e); }
  });

  router.post('/pair', {
    logLevel: 'silent', bodyLimit: 4096, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { body: { type: 'object', required: ['code'], additionalProperties: false, properties: { code: { type: 'string', maxLength: 64 }, name: { type: 'string', maxLength: 80 }, device: deviceSchema } } },
  }, async (req, reply) => {
    try { return reply.code(201).send(await pair(ctx, req.body)); } catch (e) { return sendError(reply, e); }
  });

  router.post('/device/telemetry', {
    logLevel: 'silent', bodyLimit: 65_536, config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    schema: { body: telemetrySchema },
  }, async (req, reply) => {
    try {
      const { dev, instance } = await authenticate(ctx, req.headers.authorization);
      const accepted = await applyTelemetry(ctx, instance, dev, req.body);
      return reply.code(202).send({ ok: true, accepted, telemetryMin: Number(instance.config?.telemetryMin) || 15 });
    } catch (e) { return sendError(reply, e); }
  });

  router.get('/instances/:id/state', { schema: { params } }, async (req, reply) => {
    try {
      const inst = await visible(req);
      return { instanceId: inst.id, canManage: canManage(req.currentUser, inst), ...snapshot(await deviceOf(ctx, inst.id)) };
    } catch (e) { return sendError(reply, e); }
  });

  router.get('/instances/:id/history', { schema: { params, querystring: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 500, default: 96 } } } } }, async (req, reply) => {
    try {
      const inst = await visible(req);
      const rows = await samples(ctx).find({ instanceId: inst.id }, { projection: { _id: 0, at: 1, battery: 1, storage: 1 } }).sort({ at: -1 }).limit(req.query.limit).toArray();
      return { instanceId: inst.id, samples: rows.reverse() };
    } catch (e) { return sendError(reply, e); }
  });

  router.delete('/instances/:id/token', { preHandler: operate, schema: { params } }, async (req, reply) => {
    try {
      const inst = await visible(req, canManage);
      await devices(ctx).deleteOne({ instanceId: inst.id });
      router.audit?.(req, 'mobile-devices.revoke', { target: { type: 'mobile-device', id: inst.id } });
      return { ok: true };
    } catch (e) { return sendError(reply, e); }
  });
}
