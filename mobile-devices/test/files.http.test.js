// Routes fichiers en HTTP réel : vrai service de stockage du cœur sur un dossier temporaire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import Fastify from 'fastify';
import { createStorageService } from '../../../core/backend/src/storage/service.js';
import { createMemoryAccessRepo } from '../../../core/backend/src/storage/access.js';
import { createFileRoutes } from '../backend/files.js';
import { hash } from '../backend/store.js';

const TOKEN = 'a'.repeat(40);

test('routes fichiers : liste, envoi, téléchargement, conflit, évasion et interruption', async (t) => {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'ologicos-phone-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'docs'));
  await fs.writeFile(path.join(root, 'secret.txt'), 'secret');
  await fs.symlink(root, path.join(root, 'docs', 'out'));

  const storage = createStorageService({
    registry: new Map([['file-manager', { moduleId: 'file-manager', status: 'loaded', manifest: { federation: { files: { protocolKey: 'transport', operatorAccessKey: 'op', aiAccessKey: 'ai' } } } }]]),
    instances: {
      list: async () => [{ id: 's1', name: 'NAS', enabled: true, config: { transport: 'local', op: 'write' } }],
      getDecrypted: async () => ({ config: { transport: 'local', basePath: root } }),
    },
    accessRepo: createMemoryAccessRepo(), deps: {}, log: {},
  });
  const col = (rows) => ({
    findOne: async (f) => rows.find((r) => Object.entries(f).every(([k, v]) => r[k] === v)) ?? null,
    find: (f) => ({ sort: () => ({ toArray: async () => rows.filter((r) => Object.entries(f).every(([k, v]) => r[k] === v)) }) }),
  });
  const data = {
    devices: col([{ instanceId: 'i1', ownerId: 'u1', tokenHash: hash(TOKEN) }]),
    shares: col([{ id: 'sh1', instanceId: 'i1', ref: 'file-manager:s1', folder: 'docs', access: 'write' }]),
  };
  const events = [];
  const app = Fastify();
  createFileRoutes({
    moduleId: 'mobile-devices', storage, db: { collection: (n) => data[n] }, events: { emit: (type, payload) => events.push(payload) },
    users: { resolve: async () => ({ isActive: true, role: 'operator', allowedModules: '*' }) },
    getInstance: async () => ({ id: 'i1', name: 'Pixel', enabled: true }),
    router: Object.assign(app, { requireRole: () => async () => {} }),
  }, { visible: async () => ({}), canManage: () => true, operate: async () => {}, params: { type: 'object' }, uid: () => 'u1' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.server.address().port}/device/files`;
  const auth = { authorization: `Bearer ${TOKEN}` };
  const upload = (query, body, headers = auth) => fetch(`${base}/content?share=sh1&${query}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream' }, body });
  const get = (url, headers = auth) => fetch(base + url, { headers });

  assert.equal((await get('/shares', {})).status, 401);
  assert.deepEqual((await (await get('/shares')).json()).shares, [{ id: 'sh1', name: 'NAS / docs', access: 'write' }]);
  assert.equal((await upload('name=x', 'x', {})).status, 401);

  assert.deepEqual(await (await upload('name=a.txt', 'un')).json(), { name: 'a.txt' });
  assert.deepEqual(await (await upload('name=a.txt', 'deux')).json(), { name: 'a (2).txt' });
  assert.equal(await fs.readFile(path.join(root, 'docs', 'a.txt'), 'utf8'), 'un');
  const down = await get('/content?share=sh1&path=a%20(2).txt');
  assert.equal(down.status, 200);
  assert.match(down.headers.get('content-disposition'), /^attachment; filename="a \(2\)\.txt"/);
  assert.equal(await down.text(), 'deux');

  const folder = await fetch(`${base}/folder`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ share: 'sh1', name: 'photos' }) });
  assert.equal(folder.status, 201);
  const listed = await (await get('?share=sh1')).json();
  assert.deepEqual(listed.entries.map((e) => e.name).sort(), ['a (2).txt', 'a.txt', 'photos']);

  for (const url of ['/content?share=sh1&path=..%2Fsecret.txt', '/content?share=sh1&path=out%2Fsecret.txt', '?share=sh1&path=out']) {
    assert.ok([400, 404].includes((await get(url)).status), url);
  }
  assert.equal((await upload('name=b&path=out', 'b')).status, 404);
  assert.equal((await upload('name=..%2Fb', 'b')).status, 400);

  // Téléphone coupé au milieu du corps : rien sous le nom final, aucun temporaire.
  await new Promise((done) => {
    const req = http.request(`${base}/content?share=sh1&name=big.bin`, { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream', 'content-length': 1_000_000 } });
    req.on('error', () => {});
    req.write(Buffer.alloc(10_000));
    setTimeout(() => { req.destroy(); setTimeout(done, 200); }, 200);
  });
  assert.deepEqual((await fs.readdir(path.join(root, 'docs'))).sort(), ['a (2).txt', 'a.txt', 'out', 'photos']);
  assert.deepEqual(events.map((e) => e.direction), ['upload', 'upload', 'download']);
});
