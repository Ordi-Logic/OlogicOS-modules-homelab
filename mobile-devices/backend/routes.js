// Montées sous /api/modules/mobile-devices. Publiques : `/pair` (code à usage unique) et `/device/*` (jeton d'appareil) ; le reste exige un JWT.
import QRCode from 'qrcode';
import { pair, createPairing, authenticate } from './pairing.js';
import { applyTelemetry, telemetrySchema, deviceSchema } from './telemetry.js';
import { messages } from './hub.js';
import { sendRing, sendLocate, sendMessage, sendUpdate, MESSAGE_MAX } from './commands.js';
import { policyOf } from './policy.js';
import { updateInfo } from './release.js';
import { listZones, replaceZones, zones, MAX_ZONES } from './zones.js';
import { devices, samples, deviceOf, snapshot } from './store.js';
import { createFileRoutes, shares } from './files.js';

const uid = (u) => String(u._id ?? u.id);
/** Instances privées : propriétaire ou admin. Le cœur ne filtre pas les routes de module, c'est à faire ici. */
export const canSee = (user, inst) => user.role === 'admin' || String(inst.ownerId ?? '') === uid(user) || inst.visibility !== 'private';
export const canManage = (user, inst) => user.role === 'admin' || String(inst.ownerId ?? '') === uid(user);

export async function createRoutes(ctx, hub, tiles, releases) {
  const { router, getInstance } = ctx;
  const operate = router.requireRole('admin', 'operator');
  const params = { type: 'object', required: ['id'], properties: { id: { type: 'string', maxLength: 64 } } };
  const sendError = (reply, e) => {
    if (e?.statusCode && (e.statusCode < 500 || e.statusCode === 502)) return reply.code(e.statusCode).send({ error: e.code ?? 'error' });
    ctx.logger?.warn?.({ err: e?.code ?? 'error' }, 'mobile-devices: requête échouée');
    return reply.code(500).send({ error: 'error' });
  };
  const visible = async (req, check = canSee) => {
    const inst = await getInstance(req.params.id);
    if (!check(req.currentUser, inst)) throw Object.assign(new Error('not_found'), { statusCode: 404, code: 'not_found' });
    return inst;
  };

  if (ctx.storage) createFileRoutes(ctx, { visible, canManage, operate, params, uid });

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
      return reply.code(202).send({ ok: true, accepted, telemetryMin: Number(instance.config?.telemetryMin) || 15, policy: policyOf(instance) });
    } catch (e) { return sendError(reply, e); }
  });

  router.get('/device/stream', { logLevel: 'silent', config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    let instance;
    try { ({ instance } = await authenticate(ctx, req.headers.authorization)); } catch (e) { return sendError(reply, e); }
    reply.hijack();
    reply.raw.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    try { await hub.attach(instance.id, reply.raw, req.headers.authorization); } catch (e) {
      ctx.logger?.warn?.({ err: e?.code ?? 'error' }, 'mobile-devices: flux interrompu');
      hub.drop(instance.id);
    }
    return reply;
  });

  router.post('/device/messages/:mid/ack', {
    logLevel: 'silent', config: { rateLimit: { max: 240, timeWindow: '1 minute' } },
    schema: { params: { type: 'object', required: ['mid'], properties: { mid: { type: 'string', pattern: '^[A-Za-z0-9_-]{8,32}$' } } } },
  }, async (req, reply) => {
    try {
      const { instance } = await authenticate(ctx, req.headers.authorization);
      await hub.ack(instance.id, req.params.mid);
      return { ok: true };
    } catch (e) { return sendError(reply, e); }
  });

  router.get('/device/apk', { logLevel: 'silent', config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req, reply) => {
    try {
      await authenticate(ctx, req.headers.authorization);
      const { body } = await releases.apk();
      return reply.header('cache-control', 'no-store').type('application/vnd.android.package-archive').send(body);
    } catch (e) { return sendError(reply, e); }
  });

  const command = (path, action, body, run) => router.post(`/instances/:id/${path}`, {
    preHandler: operate, config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { params, ...(body ? { body } : {}) },
  }, async (req, reply) => {
    try {
      const inst = await visible(req, canManage);
      const out = await run(inst, { userId: uid(req.currentUser), role: req.currentUser.role }, req.body);
      router.audit?.(req, action, { target: { type: 'mobile-device', id: inst.id } }); // jamais le texte du message
      return out;
    } catch (e) { return sendError(reply, e); }
  });
  command('ring', 'mobile-devices.ring', null, (inst, who) => sendRing(ctx, hub, inst, who));
  command('locate', 'mobile-devices.locate', null, (inst, who) => sendLocate(ctx, hub, inst, who));
  command('update', 'mobile-devices.update', null, (inst, who) => sendUpdate(ctx, hub, releases, inst, who));
  command('message', 'mobile-devices.message', { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string', minLength: 1, maxLength: MESSAGE_MAX } } },
    (inst, who, b) => sendMessage(ctx, hub, inst, who, b.text));

  router.get('/instances/:id/state', { schema: { params } }, async (req, reply) => {
    try {
      const inst = await visible(req);
      const dev = await deviceOf(ctx, inst.id);
      return { instanceId: inst.id, canManage: canManage(req.currentUser, inst), reachable: hub.connected(inst.id), policy: policyOf(inst), ...snapshot(dev), update: updateInfo(dev, dev ? await releases.latest() : null) };
    } catch (e) { return sendError(reply, e); }
  });

  router.get('/instances/:id/history', { schema: { params, querystring: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 500, default: 96 } } } } }, async (req, reply) => {
    try {
      const inst = await visible(req);
      const rows = await samples(ctx).find({ instanceId: inst.id }, { projection: { _id: 0, at: 1, battery: 1, storage: 1 } }).sort({ at: -1 }).limit(req.query.limit).toArray();
      return { instanceId: inst.id, samples: rows.reverse() };
    } catch (e) { return sendError(reply, e); }
  });

  // Position : réservée au propriétaire et aux admins (même si l'instance est partagée), consultation d'autrui journalisée.
  const audited = new Map(); // « compte:instance » → dernière entrée d'audit (l'interface se rafraîchit à chaque envoi)
  const private_ = async (req) => {
    const inst = await visible(req, canManage);
    const key = `${uid(req.currentUser)}:${inst.id}`;
    if (String(inst.ownerId ?? '') !== uid(req.currentUser) && Date.now() - (audited.get(key) ?? 0) > 10 * 60_000) {
      audited.set(key, Date.now());
      router.audit?.(req, 'mobile-devices.location.view', { target: { type: 'mobile-device', id: inst.id } });
    }
    return inst;
  };

  router.get('/instances/:id/location', { schema: { params, querystring: { type: 'object', properties: { hours: { type: 'integer', minimum: 1, maximum: 720, default: 24 } } } } }, async (req, reply) => {
    try {
      const inst = await private_(req);
      const dev = await deviceOf(ctx, inst.id);
      const rows = await samples(ctx)
        .find({ instanceId: inst.id, at: { $gt: new Date(Date.now() - req.query.hours * 3_600_000) }, location: { $ne: null } }, { projection: { _id: 0, at: 1, location: 1 } })
        .sort({ at: -1 }).limit(1000).toArray();
      const net = dev?.last?.network ?? null;
      return {
        instanceId: inst.id,
        shared: policyOf(inst).location && dev?.device?.collect?.location === true,
        position: dev?.position ?? null,
        wifi: net?.ssid || net?.ip ? { ssid: net.ssid ?? null, ip: net.ip ?? null } : null,
        track: rows.reverse().map((r) => ({ at: r.at, ...r.location })),
      };
    } catch (e) { return sendError(reply, e); }
  });

  /** Efface les positions enregistrées (les autres mesures restent). */
  router.delete('/instances/:id/location', { preHandler: operate, schema: { params } }, async (req, reply) => {
    try {
      const inst = await visible(req, canManage);
      await samples(ctx).updateMany({ instanceId: inst.id }, { $set: { location: null } });
      await devices(ctx).updateOne({ instanceId: inst.id }, { $set: { position: null, zoneState: {} } });
      router.audit?.(req, 'mobile-devices.location.erase', { target: { type: 'mobile-device', id: inst.id } });
      return { ok: true };
    } catch (e) { return sendError(reply, e); }
  });

  router.get('/instances/:id/zones', { schema: { params } }, async (req, reply) => {
    try { const inst = await private_(req); return { zones: await listZones(ctx, inst.id) }; } catch (e) { return sendError(reply, e); }
  });

  const zone = {
    type: 'object', required: ['name', 'lat', 'lon', 'radius'], additionalProperties: false,
    properties: { id: { type: 'string', maxLength: 32 }, name: { type: 'string', minLength: 1, maxLength: 60 }, lat: { type: 'number', minimum: -90, maximum: 90 }, lon: { type: 'number', minimum: -180, maximum: 180 }, radius: { type: 'number', minimum: 50, maximum: 100_000 } },
  };
  router.put('/instances/:id/zones', { preHandler: operate, schema: { params, body: { type: 'object', required: ['zones'], additionalProperties: false, properties: { zones: { type: 'array', maxItems: MAX_ZONES, items: zone } } } } }, async (req, reply) => {
    try {
      const inst = await visible(req, canManage);
      const saved = await replaceZones(ctx, inst.id, req.body.zones);
      await devices(ctx).updateOne({ instanceId: inst.id }, { $set: { zoneState: {} } });
      router.audit?.(req, 'mobile-devices.zones', { target: { type: 'mobile-device', id: inst.id } });
      return { zones: saved };
    } catch (e) { return sendError(reply, e); }
  });

  router.get('/map', async (_req, reply) => {
    try { return { attribution: (await tiles.current()).attribution }; } catch (e) { return sendError(reply, e); }
  });
  router.get('/tiles/:z/:x/:y', {
    config: { rateLimit: { max: 600, timeWindow: '1 minute' } },
    schema: { params: { type: 'object', required: ['z', 'x', 'y'], properties: { z: { type: 'integer' }, x: { type: 'integer' }, y: { type: 'integer' } } } },
  }, async (req, reply) => {
    try {
      const tile = await tiles.get(req.params.z, req.params.x, req.params.y);
      return reply.header('cache-control', 'private, max-age=86400').type(tile.type).send(tile.body);
    } catch (e) { return sendError(reply, e); }
  });

  const admin = router.requireRole('admin');
  router.get('/settings', { preHandler: admin }, async (_req, reply) => {
    try { return await tiles.current(); } catch (e) { return sendError(reply, e); }
  });
  router.put('/settings', { preHandler: admin, schema: { body: { type: 'object', required: ['tileUrl', 'attribution'], additionalProperties: false, properties: { tileUrl: { type: 'string', maxLength: 300 }, attribution: { type: 'string', maxLength: 120 } } } } }, async (req, reply) => {
    try {
      const out = await tiles.save(req.body);
      router.audit?.(req, 'mobile-devices.settings', {});
      return out;
    } catch (e) { return sendError(reply, e); }
  });

  router.delete('/instances/:id/token', { preHandler: operate, schema: { params } }, async (req, reply) => {
    try {
      const inst = await visible(req, canManage);
      await devices(ctx).deleteOne({ instanceId: inst.id });
      await messages(ctx).deleteMany({ instanceId: inst.id });
      await zones(ctx).deleteMany({ instanceId: inst.id });
      await shares(ctx).deleteMany({ instanceId: inst.id });
      hub.drop(inst.id);
      router.audit?.(req, 'mobile-devices.revoke', { target: { type: 'mobile-device', id: inst.id } });
      return { ok: true };
    } catch (e) { return sendError(reply, e); }
  });
}
