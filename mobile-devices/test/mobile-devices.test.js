import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pair, createPairing, authenticate, serverUrl, CODE_TTL_MS } from '../backend/pairing.js';
import { applyTelemetry, accept } from '../backend/telemetry.js';
import { presence } from '../backend/jobs.js';
import { canSee, canManage } from '../backend/routes.js';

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
