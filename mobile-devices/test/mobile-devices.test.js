import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pair, createPairing, authenticate, serverUrl, CODE_TTL_MS } from '../backend/pairing.js';
import { applyTelemetry, accept } from '../backend/telemetry.js';
import { presence } from '../backend/jobs.js';
import { canSee, canManage } from '../backend/routes.js';
import { createHub, TTL_MS, MAX_PENDING } from '../backend/hub.js';
import { sendRing, sendMessage, mayCommand } from '../backend/commands.js';
import { alertSubscription } from '../backend/notify.js';
import { policyOf, inSchedule, filterSample } from '../backend/policy.js';
import { distance, evaluate, replaceZones } from '../backend/zones.js';
import { createTiles, checkTileUrl } from '../backend/tiles.js';
import { snapshot } from '../backend/store.js';
import { sendLocate } from '../backend/commands.js';

/** Mini-collection : égalité, `$gt`, `$set`, upsert. */
function collection() {
  const rows = [];
  const match = (r, f) => Object.entries(f).every(([k, v]) => (v?.$gt !== undefined ? r[k] > v.$gt : v instanceof Date ? +r[k] === +v : r[k] === v));
  return {
    rows,
    async insertOne(d) { rows.push({ ...d }); },
    async findOne(f) { return rows.find((r) => match(r, f)) ?? null; },
    async findOneAndDelete(f) { const i = rows.findIndex((r) => match(r, f)); return i < 0 ? null : rows.splice(i, 1)[0]; },
    async updateOne(f, u, o) { const r = rows.find((x) => match(x, f)); if (r) Object.assign(r, u.$set); else if (o?.upsert) rows.push({ ...u.$set }); },
    async deleteOne(f) { const i = rows.findIndex((r) => match(r, f)); if (i >= 0) rows.splice(i, 1); },
    find(f) {
      let out = rows.filter((r) => match(r, f));
      const cursor = { sort: (s) => { const [k, dir] = Object.entries(s)[0]; out = [...out].sort((a, b) => (a[k] - b[k]) * dir); return cursor; }, toArray: async () => out };
      return cursor;
    },
    async deleteMany(f) { for (let i = rows.length - 1; i >= 0; i -= 1) if (match(rows[i], f)) rows.splice(i, 1); },
  };
}

function context() {
  const cols = {};
  const instances = new Map();
  const users = new Map([['u1', { isActive: true, serviceOnly: false, role: 'operator', allowedModules: '*' }]]);
  const events = [];
  let n = 0;
  return {
    moduleId: 'mobile-devices', events: { emit: (type, payload, opts) => events.push({ type, payload, ...opts }) }, emitted: events, users: { resolve: async (id) => users.get(id) ?? null }, accounts: users,
    db: { collection: (name) => (cols[name] ??= collection()) }, cols, instancesMap: instances,
    instances: {
      create: async ({ name, config, ownerId }) => {
        if ([...instances.values()].some((i) => i.name === name)) throw Object.assign(new Error('dup'), { statusCode: 409 });
        const inst = { id: `i${++n}`, name, config, ownerId, visibility: 'private', enabled: true };
        instances.set(inst.id, inst);
        return inst;
      },
      remove: async (id) => { instances.delete(id); },
    },
    getInstance: async (id) => instances.get(id) ?? Promise.reject(Object.assign(new Error('nf'), { statusCode: 404 })),
    getInstanceAlertThreshold: async () => null,
  };
}

const codeOf = (out) => JSON.parse(out.payload).code;
const paired = async (ctx, name = 'Pixel') => pair(ctx, { code: codeOf(await createPairing(ctx, 'u1', 'https://os.example.com/x')), name });

test('appairage : code à usage unique, instance privée au compte, jeton jamais stocké en clair', async () => {
  const ctx = context();
  const out = await createPairing(ctx, 'u1', 'https://os.example.com/chemin');
  assert.equal(JSON.parse(out.payload).url, 'https://os.example.com');
  const res = await pair(ctx, { code: codeOf(out), device: { manufacturer: 'Google', model: 'Pixel 9' } });
  assert.equal(res.name, 'Google Pixel 9');
  assert.equal(ctx.instancesMap.get(res.deviceId).ownerId, 'u1');
  assert.ok(!JSON.stringify(ctx.cols.devices.rows).includes(res.token));
  await assert.rejects(pair(ctx, { code: codeOf(out) }), { code: 'INVALID_CODE' });
  assert.equal((await paired(ctx, 'Google Pixel 9')).name, 'Google Pixel 9 (2)');
});

test('appairage : code expiré, adresse non https et compte lecteur refusés', async () => {
  const ctx = context();
  const out = await createPairing(ctx, 'u1', 'https://os.example.com', Date.now() - CODE_TTL_MS - 1000);
  await assert.rejects(pair(ctx, { code: codeOf(out) }), { code: 'INVALID_CODE' });
  for (const bad of ['http://os.example.com', 'https://a:b@os.example.com', 'pas une url']) assert.throws(() => serverUrl(bad), { code: 'INVALID_URL' });
  const ok = await createPairing(ctx, 'u1', 'https://os.example.com');
  ctx.accounts.get('u1').role = 'viewer';
  await assert.rejects(pair(ctx, { code: codeOf(ok) }), { code: 'INVALID_CODE' });
});

test('jeton : accepté, puis refusé après désactivation, révocation ou compte désactivé', async () => {
  const ctx = context();
  const { token, deviceId } = await paired(ctx);
  const header = `Bearer ${token}`;
  assert.equal((await authenticate(ctx, header)).instance.id, deviceId);
  await assert.rejects(authenticate(ctx, 'Bearer aaaaaaaaaaaaaaaaaaaaaaaa'), { statusCode: 401 });
  await assert.rejects(authenticate(ctx, undefined), { statusCode: 401 });
  ctx.instancesMap.get(deviceId).enabled = false;
  await assert.rejects(authenticate(ctx, header), { statusCode: 403 });
  ctx.instancesMap.get(deviceId).enabled = true;
  ctx.accounts.get('u1').isActive = false;
  await assert.rejects(authenticate(ctx, header), { statusCode: 401 });
  ctx.accounts.get('u1').isActive = true;
  await ctx.cols.devices.deleteMany({ instanceId: deviceId });
  await assert.rejects(authenticate(ctx, header), { statusCode: 401 });
});

test('télémétrie : alerte au franchissement seulement, lot ancien sans effet sur l’état, renvoi sans doublon', async () => {
  const ctx = context();
  const { token } = await paired(ctx);
  const send = async (at, level, free) => {
    const { dev, instance } = await authenticate(ctx, `Bearer ${token}`);
    return applyTelemetry(ctx, instance, { ...dev }, { samples: [{ at: new Date(at).toISOString(), battery: { level }, storage: { freeBytes: free, totalBytes: 100 } }] });
  };
  const alerts = () => ctx.emitted.filter((e) => e.severity === 'warning').map((e) => e.type);
  const now = Date.now();
  await send(now - 60_000, 10, 5);
  await send(now - 60_000, 10, 5);
  assert.deepEqual(alerts(), ['mobile-devices.low_storage', 'mobile-devices.low_battery']);
  assert.equal(ctx.cols.samples.rows.length, 1);
  await send(now - 3_600_000, 90, 90);
  assert.equal(ctx.cols.devices.rows[0].last.battery.level, 10);
});

test('mesures futures ou hors rétention écartées', () => {
  const now = Date.now();
  const at = (ms) => ({ at: new Date(now + ms).toISOString() });
  assert.equal(accept([at(3_600_000), at(-40 * 86_400_000), at(-1000), { at: 'x' }], 30, now).length, 1);
});

test('présence : hors ligne signalé une seule fois, en « degraded »', async () => {
  const ctx = context();
  const { deviceId } = await paired(ctx);
  const inst = ctx.instancesMap.get(deviceId);
  assert.deepEqual(await presence(inst, ctx), { status: 'ok' });
  ctx.cols.devices.rows[0].lastSeenAt = new Date(Date.now() - 3 * 3_600_000);
  assert.equal((await presence(inst, ctx)).status, 'degraded');
  await presence(inst, ctx);
  assert.equal(ctx.emitted.filter((e) => e.type === 'mobile-devices.offline').length, 1);
  assert.equal((await presence({ id: 'autre', config: {} }, ctx)).error, 'NOT_PAIRED');
});

test('instance privée : invisible à un autre compte, gérée par son propriétaire ou un admin', () => {
  const inst = { ownerId: 'u1', visibility: 'private' };
  assert.equal(canSee({ _id: 'u2', role: 'operator' }, inst), false);
  assert.equal(canSee({ _id: 'u1', role: 'operator' }, inst), true);
  assert.equal(canSee({ _id: 'u2', role: 'admin' }, inst), true);
  assert.equal(canManage({ _id: 'u2', role: 'operator' }, { ...inst, visibility: 'shared' }), false);
});

/** Réponse HTTP minimale d'un flux SSE. */
function stream() {
  const listeners = [];
  const out = { text: '', ended: false, write(s) { out.text += s; }, on: (_e, fn) => listeners.push(fn), end() { out.ended = true; listeners.forEach((fn) => fn()); } };
  return out;
}
const ids = (s) => [...s.text.matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]);

test('flux : message en attente livré à la connexion, accusé, commande expirée abandonnée', async (t) => {
  const ctx = context();
  let clock = Date.now();
  const hub = createHub(ctx, { now: () => clock });
  t.after(() => hub.closeAll());
  const { token, deviceId } = await paired(ctx);
  const inst = ctx.instancesMap.get(deviceId);
  assert.equal((await sendMessage(ctx, hub, inst, undefined, '  Bonjour  ')).delivered, false);
  await sendRing(ctx, hub, inst, undefined);
  clock += TTL_MS.ring + 1;
  const first = stream();
  await hub.attach(deviceId, first, `Bearer ${token}`);
  assert.match(first.text, /event: message\ndata: \{"text":"Bonjour"/);
  assert.doesNotMatch(first.text, /event: ring/);
  await hub.ack(deviceId, ids(first)[0]);
  const second = stream();
  await hub.attach(deviceId, second, `Bearer ${token}`);
  assert.equal(first.ended, true);
  assert.deepEqual(ids(second), []);
  assert.equal((await sendRing(ctx, hub, inst, undefined)).delivered, true);
});

test('flux : rien n’est écrit après révocation, et la file reste bornée', async (t) => {
  const ctx = context();
  const hub = createHub(ctx);
  t.after(() => hub.closeAll());
  const { token, deviceId } = await paired(ctx);
  const res = stream();
  await hub.attach(deviceId, res, `Bearer ${token}`);
  await ctx.cols.devices.deleteMany({ instanceId: deviceId });
  assert.equal((await hub.enqueue(deviceId, 'message', { text: 'secret' })).delivered, false);
  assert.equal(res.ended, true);
  assert.doesNotMatch(res.text, /secret/);
  for (let i = 0; i < MAX_PENDING + 5; i += 1) await hub.enqueue(deviceId, 'message', { text: String(i) });
  assert.equal(ctx.cols.messages.rows.length, MAX_PENDING);
});

test('commandes : propriétaire ou admin, téléphone actif et appairé, texte borné', async () => {
  const ctx = context();
  const hub = createHub(ctx);
  const { deviceId } = await paired(ctx);
  const inst = ctx.instancesMap.get(deviceId);
  assert.equal(mayCommand({ userId: 'u2', role: 'operator' }, inst), false);
  assert.equal(mayCommand({ userId: 'u2', role: 'admin' }, inst), true);
  await assert.rejects(sendRing(ctx, hub, inst, { userId: 'u2', role: 'operator' }), { statusCode: 403 });
  for (const bad of ['', '   ', 'x'.repeat(501), 4]) await assert.rejects(sendMessage(ctx, hub, inst, undefined, bad), { code: 'INVALID_MESSAGE' });
  await assert.rejects(sendRing(ctx, hub, { ...inst, enabled: false }, undefined), { code: 'DISABLED' });
  await assert.rejects(sendRing(ctx, hub, { id: 'autre', enabled: true }, undefined), { code: 'NOT_PAIRED' });
});

test('alertes : livrées aux seuls téléphones du destinataire', async () => {
  const ctx = context();
  const hub = createHub(ctx);
  const { deviceId } = await paired(ctx);
  const sub = alertSubscription(ctx, hub);
  assert.deepEqual(await sub.users(), ['u1']);
  await sub.deliver('u2', { severity: 'critical', type: 'x.y', moduleId: 'x' });
  await sub.deliver('u1', { severity: 'warning', type: 'x.y', moduleId: 'x' });
  assert.deepEqual(ctx.cols.messages.rows.map((m) => [m.instanceId, m.kind, m.data.type]), [[deviceId, 'alert', 'x.y']]);
});

const here = { lat: 45.5017, lon: -73.5673, accuracy: 10 };
const far = { lat: 45.52, lon: -73.5673, accuracy: 10 };

test('politique : le serveur retire ce qu’il n’autorise pas, plage horaire comprise', () => {
  const at = new Date('2026-12-28T12:00:00Z');
  const full = { at, tz: -300, location: here, network: { type: 'wifi', ssid: 'maison', ip: '10.0.0.2' }, usage: { since: 'x', mobileBytes: 1, wifiBytes: 1 } };
  assert.deepEqual(Object.keys(filterSample(full, policyOf({ config: {} }))).sort(), ['at', 'location', 'network', 'usage']);
  const off = filterSample(full, policyOf({ config: { shareLocation: false, shareUsage: false } }));
  assert.deepEqual([off.location, off.usage, off.network.ssid, off.network.ip], [undefined, undefined, undefined, '10.0.0.2']);
  const night = policyOf({ config: { trackFrom: '18:00', trackTo: '06:00' } }); // 7 h locales : hors plage
  assert.equal(filterSample(full, night).location, undefined);
  assert.equal(filterSample(full, night).network.ssid, undefined);
  assert.equal(inSchedule(night, new Date('2026-12-28T06:00:00Z'), -300), true);
  assert.equal(inSchedule(policyOf({ config: { trackFrom: '8h', trackTo: '17:00' } }), at), true);
});

test('zones : première position muette, sortie avec marge, position imprécise ignorée', () => {
  const zone = { zid: 'z', name: 'Bureau', radius: 100, lat: here.lat, lon: here.lon };
  assert.ok(Math.abs(distance(here, far) - 2035) < 50);
  const first = evaluate([zone], here);
  assert.deepEqual([first.state, first.changes], [{ z: true }, []]);
  const edge = { lat: here.lat + 0.00105, lon: here.lon, accuracy: 40 }; // ~117 m
  assert.equal(evaluate([zone], edge, first.state).changes.length, 0);
  assert.equal(evaluate([zone], { ...far, accuracy: 500 }, first.state).state.z, true);
  assert.deepEqual(evaluate([zone], far, first.state).changes, [{ zone: 'Bureau', inside: false }]);
});

test('télémétrie : position, zones et quota, puis oubli quand le partage est retiré', async () => {
  const ctx = context();
  const { token, deviceId } = await paired(ctx);
  const inst = ctx.instancesMap.get(deviceId);
  inst.config = { dataQuotaGb: 1 };
  await replaceZones(ctx, deviceId, [{ name: 'Bureau', radius: 100, lat: here.lat, lon: here.lon }]);
  let t = Date.now() - 100_000;
  const send = async (location, collect, mobileBytes = 0) => {
    const { dev, instance } = await authenticate(ctx, `Bearer ${token}`);
    t += 1000;
    await applyTelemetry(ctx, instance, { ...dev }, { device: { collect }, samples: [{ at: new Date(t).toISOString(), location, network: { type: 'wifi', ssid: 'maison', ip: '10.0.0.2' }, usage: { since: 'x', mobileBytes, wifiBytes: 0 } }] });
  };
  await send(here, { location: true });
  await send(far, { location: true }, 9e8);
  const types = ctx.emitted.map((e) => e.type);
  assert.ok(types.includes('mobile-devices.zone_exit') && types.includes('mobile-devices.data_quota'));
  assert.ok(!JSON.stringify(ctx.emitted).includes(String(far.lat)) && !JSON.stringify(ctx.emitted).includes('maison'));
  const dev = ctx.cols.devices.rows[0];
  assert.equal(dev.position.lat, far.lat);
  const view = JSON.stringify(snapshot(dev));
  for (const secret of [String(far.lat), 'maison', '10.0.0.2']) assert.ok(!view.includes(secret), secret);
  await send(undefined, { location: false });
  assert.equal(ctx.cols.devices.rows[0].position, null);
  inst.config = { shareLocation: false };
  await assert.rejects(sendLocate(ctx, createHub(ctx), inst, undefined), { code: 'LOCATION_DISABLED' });
});

test('tuiles : https obligatoire, coordonnées bornées, cache, réponse non image refusée', async () => {
  const ctx = context();
  let calls = 0;
  let type = 'image/png';
  ctx.connectors = { rest: { request: async () => { calls += 1; return { ok: true, headers: { 'content-type': type }, body: Buffer.from('x') }; } } };
  const tiles = createTiles(ctx);
  await tiles.get(1, 0, 0);
  await tiles.get(1, 0, 0);
  assert.equal(calls, 1);
  await assert.rejects(tiles.get(1, 2, 0), { statusCode: 404 });
  type = 'text/html';
  await assert.rejects(tiles.get(1, 1, 0), { statusCode: 502 });
  for (const bad of ['http://t/{z}/{x}/{y}', 'https://t/{z}/{x}', 'https://a:b@t/{z}/{x}/{y}']) assert.throws(() => checkTileUrl(bad), { code: 'INVALID_URL' });
});
