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
import { sendLocate, sendUpdate } from '../backend/commands.js';
import { createHash } from 'node:crypto';
import { replaceShares, deviceShares, browse, openShare, freeName } from '../backend/files.js';
import { createReleases, compareVersions, updateInfo } from '../backend/release.js';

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

const APK = Buffer.from('apk de test');
const SHA = createHash('sha256').update(APK).digest('hex');
const ASSET = 'https://github.com/Ordi-Logic/OlogicOS/releases/download/android-v0.5.0/OlogicOS.apk';

/** GitHub simulé : liste des releases, redirection vers le stockage, puis le fichier. */
function github({ location = 'https://release-assets.githubusercontent.com/f', body = APK } = {}) {
  const asked = [];
  const release = (tag, extra) => ({ tag_name: tag, assets: [{ name: 'OlogicOS.apk', size: APK.length, digest: `sha256:${SHA}`, browser_download_url: ASSET }], ...extra });
  return {
    asked,
    async request({ url }) {
      asked.push(url);
      if (url.startsWith('https://api.github.com/')) return { ok: true, status: 200, headers: {}, body: [release('v9.9.9'), release('android-v0.4.0'), release('android-v0.5.0'), release('android-v0.6.0', { draft: true })] };
      if (url === ASSET) return { ok: false, status: 302, headers: { location }, body: Buffer.alloc(0) };
      return { ok: true, status: 200, headers: {}, body };
    },
  };
}

test('versions : comparaison numérique, version illisible ignorée', () => {
  assert.ok(compareVersions('0.10.0', '0.9.9') > 0);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.0', '1.0.0'), null);
  assert.deepEqual(updateInfo({ device: { appVersion: '0.3.2' } }, { version: '0.5.0' }), { latest: '0.5.0', available: true, supported: false });
  assert.equal(updateInfo({ device: {} }, { version: '0.5.0' }).available, false);
});

test('APK : dernière release Android, redirection GitHub suivie, un seul téléchargement', async () => {
  const rest = github();
  const releases = createReleases({ connectors: { rest } });
  const [a, b] = await Promise.all([releases.apk(), releases.apk()]);
  assert.equal(a.version, '0.5.0');
  assert.deepEqual(b.body, APK);
  assert.equal(rest.asked.length, 3);
});

test('APK : redirection hors GitHub ou empreinte différente refusées', async () => {
  for (const options of [{ location: 'https://exemple.com/f' }, { location: 'http://release-assets.githubusercontent.com/f' }, { body: Buffer.from('autre') }]) {
    const rest = github(options);
    await assert.rejects(createReleases({ connectors: { rest } }).apk(), { code: 'APK_UNAVAILABLE' });
    assert.ok(!rest.asked.some((u) => u.startsWith('https://exemple.com') || u.startsWith('http://')));
  }
});

test('GitHub injoignable : aucune version proposée, sans erreur', async () => {
  const releases = createReleases({ connectors: { rest: { request: async () => { throw new Error('réseau'); } } } });
  assert.equal(await releases.latest(), null);
});

test('mise à jour : refusée à une application trop ancienne ou à jour, sinon mise en file sans adresse', async () => {
  const ctx = context();
  const hub = createHub(ctx);
  const releases = createReleases({ connectors: { rest: github() } });
  const { deviceId } = await paired(ctx);
  const inst = ctx.instancesMap.get(deviceId);
  const version = (v) => { ctx.cols.devices.rows[0].device = { appVersion: v }; };
  version('0.3.2');
  await assert.rejects(sendUpdate(ctx, hub, releases, inst, undefined), { code: 'APP_TOO_OLD' });
  version('0.5.0');
  await assert.rejects(sendUpdate(ctx, hub, releases, inst, undefined), { code: 'NO_UPDATE' });
  version('0.4.0');
  await assert.rejects(sendUpdate(ctx, hub, releases, inst, { userId: 'u2', role: 'operator' }), { code: 'FORBIDDEN' });
  await sendUpdate(ctx, hub, releases, inst, undefined);
  assert.deepEqual(ctx.cols.messages.rows[0].data, { version: '0.5.0', size: APK.length, sha256: SHA });
});

test('mise à jour automatique : seulement si activée, et une fois par jour', async () => {
  const ctx = context();
  const updates = { hub: createHub(ctx), releases: createReleases({ connectors: { rest: github() } }) };
  const { deviceId } = await paired(ctx);
  const inst = ctx.instancesMap.get(deviceId);
  ctx.cols.devices.rows[0].device = { appVersion: '0.4.0' };
  await presence(inst, ctx, {}, updates);
  assert.equal(ctx.cols.messages?.rows.length ?? 0, 0);
  inst.config = { autoUpdate: true };
  await presence(inst, ctx, {}, updates);
  await presence(inst, ctx, {}, updates);
  assert.equal(ctx.cols.messages.rows.length, 1);
  ctx.cols.devices.rows[0].updateProposed.at = new Date(Date.now() - 2 * 86_400_000);
  await presence(inst, ctx, {}, updates);
  assert.equal(ctx.cols.messages.rows.length, 2);
});

// --- Échange de fichiers ---
/** Stockage en mémoire : `files` (chemin → 'dir' | 'link' | contenu), droits par rôle. */
function storage(files, rights = { admin: 'write', operator: 'write' }) {
  const level = (role) => rights[role] ?? 'none';
  const err = (code) => Object.assign(new Error(code), { code });
  return {
    rights, files,
    async list({ role }) { return level(role) === 'none' ? [] : [{ ref: 'file-manager:s1', name: 'NAS', type: 'local', access: level(role) }]; },
    async open({ role }, ref, { write = false } = {}) {
      if (ref !== 'file-manager:s1' || level(role) === 'none') throw err('NOT_FOUND');
      if (write && level(role) !== 'write') throw err('READ_ONLY');
      const stat = async (p) => { if (!(p in files)) throw err('NOT_FOUND'); return { type: ['dir', 'link'].includes(files[p]) ? files[p] : 'file' }; };
      return {
        access: level(role), stat, close: async () => {},
        listAll: async (p) => Object.keys(files).filter((k) => k !== p && k.slice(0, Math.max(0, k.lastIndexOf('/'))) === p)
          .map((k) => ({ name: k.split('/').pop(), ...(files[k] === 'dir' || files[k] === 'link' ? { type: files[k] } : { type: 'file', size: files[k].length }) })),
      };
    },
  };
}

const owner = { _id: 'u1', role: 'operator', allowedModules: '*' };
async function withShare(folder = 'docs', access = 'write') {
  const ctx = context();
  const { token, deviceId } = await paired(ctx);
  ctx.storage = storage({ docs: 'dir', 'docs/a.txt': 'abc', 'docs/out': 'link', secret: 'dir', 'secret/k.txt': 'x' });
  const inst = ctx.instancesMap.get(deviceId);
  const [share] = await replaceShares(ctx, inst, owner, [{ ref: 'file-manager:s1', folder, access }]);
  return { ctx, inst, share, who: await authenticate(ctx, `Bearer ${token}`) };
}

test('fichiers : rien par défaut, partage limité à son dossier, liens et « .. » refusés', async () => {
  const { ctx, share, who } = await withShare();
  assert.deepEqual((await browse(ctx, who, share.id)).entries.map((e) => e.name), ['a.txt']);
  for (const bad of ['..', '../secret', 'x/../../secret', './a', 'a\\b']) await assert.rejects(browse(ctx, who, share.id, bad), { code: 'INVALID_INPUT' });
  await assert.rejects(browse(ctx, who, share.id, 'out'), { code: 'NOT_FOUND' });
  await ctx.cols.shares.deleteMany({ instanceId: who.instance.id });
  assert.deepEqual(await deviceShares(ctx, who), []);
  await assert.rejects(browse(ctx, who, share.id), { code: 'NOT_FOUND' });
});

test('fichiers : le partage d’un téléphone est invisible à un autre', async () => {
  const { ctx, share } = await withShare();
  const { token } = await paired(ctx, 'Autre');
  await assert.rejects(browse(ctx, await authenticate(ctx, `Bearer ${token}`), share.id), { code: 'NOT_FOUND' });
});

test('fichiers : droit du téléphone plafonné par le droit actuel du propriétaire', async () => {
  const { ctx, share, who } = await withShare('docs', 'read');
  await assert.rejects(openShare(ctx, who, share.id, { write: true }), { code: 'READ_ONLY' });
  const rw = await withShare();
  rw.ctx.storage.rights.operator = 'read';
  assert.equal((await deviceShares(rw.ctx, rw.who))[0].access, 'read');
  await assert.rejects(openShare(rw.ctx, rw.who, rw.share.id, { write: true }), { code: 'READ_ONLY' });
  rw.ctx.storage.rights.operator = 'none';
  assert.deepEqual(await deviceShares(rw.ctx, rw.who), []);
  await assert.rejects(browse(rw.ctx, rw.who, rw.share.id), { code: 'NOT_FOUND' });
  ctx.accounts.get('u1').allowedModules = ['mobile-devices'];
  await assert.rejects(browse(ctx, who, share.id), { code: 'NOT_FOUND' });
});

test('fichiers : on n’accorde que ce qu’on a, l’existant peut être conservé ou réduit', async () => {
  const { ctx, inst } = await withShare();
  const nobody = { _id: 'u9', role: 'viewer', allowedModules: '*' };
  const ref = 'file-manager:s1';
  await assert.rejects(replaceShares(ctx, inst, nobody, [{ ref, folder: 'secret', access: 'read' }]), { code: 'FORBIDDEN' });
  assert.equal((await replaceShares(ctx, inst, nobody, [{ ref, folder: 'docs', access: 'read' }])).length, 1);
  await assert.rejects(replaceShares(ctx, inst, nobody, [{ ref, folder: 'docs', access: 'write' }]), { code: 'FORBIDDEN' });
  await assert.rejects(replaceShares(ctx, inst, owner, [{ ref, folder: '../x', access: 'read' }]), { code: 'INVALID_INPUT' });
});

test('fichiers : un nom existant n’est jamais écrasé', async () => {
  const { ctx, share, who } = await withShare();
  const { handle } = await openShare(ctx, who, share.id);
  assert.equal(await freeName(handle, ['docs'], 'a.txt'), 'a (2).txt');
  assert.equal(await freeName(handle, ['docs'], 'b.txt'), 'b.txt');
});

test('approbation : envoyée aux applications à jour, jeton chiffré dans la file, expiration de la demande', async (t) => {
  const ctx = context();
  ctx.crypto ??= { encrypt: (v) => ({ ct: Buffer.from(v).toString('base64') }), decrypt: (v) => Buffer.from(v.ct, 'base64').toString() };
  const hub = createHub(ctx);
  t.after(() => hub.closeAll());
  const { token, deviceId } = await paired(ctx);
  const sub = alertSubscription(ctx, hub);
  const expiresAt = new Date(Date.now() + 600_000);
  const notice = { moduleId: 'ologicos-copilot', ref: 'a1', token: 'jeton-secret-0123456789-abcdefghij', expiresAt, title: { fr: 'T', en: 'T' }, body: { fr: 'C', en: 'B' }, actions: ['reject'] };
  await ctx.cols.devices.updateOne({ instanceId: deviceId }, { $set: { device: { appVersion: '0.5.0' } } });
  await sub.deliverAction('u1', notice);
  assert.equal(ctx.cols.messages?.rows.length ?? 0, 0);
  await ctx.cols.devices.updateOne({ instanceId: deviceId }, { $set: { device: { appVersion: '0.6.0' } } });
  await sub.deliverAction('u1', notice);
  const [queued] = ctx.cols.messages.rows;
  assert.equal(queued.expiresAt.getTime(), expiresAt.getTime());
  assert.doesNotMatch(JSON.stringify(queued.data), /jeton-secret/);
  const res = stream();
  await hub.attach(deviceId, res, `Bearer ${token}`);
  assert.match(res.text, /event: approval\ndata: .*"token":"jeton-secret/);
});
