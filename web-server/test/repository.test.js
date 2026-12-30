// Publication d'un dépôt dans la source du site : vraie interface de fichiers du cœur (pilote local), dépôts simulés.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { createStorageService } from '../../../core/backend/src/storage/service.js';
import { createMemoryAccessRepo } from '../../../core/backend/src/storage/access.js';
import { siteFiles } from '../backend/archive.js';
import { publishRepository, republish, getLink } from '../backend/repository.js';

const cleanups = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()(); });

/** ZIP minimal (sans CRC) : [{ name, data?, mode?, deflate? }]. */
function makeZip(files) {
  const locals = []; const central = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name); const data = Buffer.from(f.data ?? ''); const body = f.deflate ? deflateRawSync(data) : data;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(f.deflate ? 8 : 0, 8); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE((3 << 8) | 20, 4); c.writeUInt16LE(f.deflate ? 8 : 0, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(((f.mode ?? 0o100644) << 16) >>> 0, 38); c.writeUInt32LE(offset, 42);
    locals.push(h, name, body); central.push(c, name); offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('archive : racine retirée, sous-dossier, fichiers cachés ignorés, chemins hostiles refusés', () => {
  const zip = makeZip([{ name: 'r/index.html', data: 'a'.repeat(500), deflate: true }, { name: 'r/.env', data: 'x' }, { name: 'r/.well-known/x', data: 'y' }, { name: 'r/dist/app.js', data: 'z' }]);
  assert.deepEqual(siteFiles(zip).map((f) => f.path), ['index.html', '.well-known/x', 'dist/app.js']);
  assert.equal(siteFiles(zip)[0].data().length, 500);
  assert.deepEqual(siteFiles(zip, 'dist').map((f) => f.path), ['app.js']);
  assert.throws(() => siteFiles(zip, 'absent'), { code: 'empty_folder' });
  for (const name of ['r/../evil', '/etc/passwd', 'r/a\\b']) assert.throws(() => siteFiles(makeZip([{ name }])), { code: 'unsafe_archive' }, name);
  assert.throws(() => siteFiles(makeZip([{ name: 'r/l', data: '/etc', mode: 0o120777 }])), { code: 'unsafe_archive' });
  assert.throws(() => siteFiles(Buffer.from('pas une archive')), { code: 'invalid_archive' });
});

test('publication : droits du stockage appliqués, fichiers écrits sous la racine du site, redéploiement', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'olo-repo-'));
  cleanups.push(() => fs.rm(dir, { recursive: true, force: true }));
  const registry = new Map([['file-manager', { moduleId: 'file-manager', status: 'loaded', manifest: { federation: { files: { protocolKey: 'transport', operatorAccessKey: 'operatorAccess', aiAccessKey: 'aiAccess', serveAccessKey: 'serveAccess' } } } }]]);
  const config = { transport: 'local', basePath: dir, operatorAccess: 'read' };
  const storage = createStorageService({ registry, instances: { list: async () => [{ id: 'src', name: 'Docs', enabled: true, config }], getDecrypted: async () => ({ config }) }, accessRepo: createMemoryAccessRepo(), log: {} });
  const rows = [];
  const links = { findOne: async () => rows[0] ?? null, updateOne: async (_f, u) => { rows[0] = { ...u.$set }; } };
  let version = 'v1'; const actors = [];
  const repositories = {
    resolve: async (_s, _r, ref, principal) => { actors.push(principal); return { ref: ref ?? 'main', sha: 'a'.repeat(40) }; },
    archive: async () => makeZip([{ name: 'r/public/index.html', data: version }, { name: 'r/public/css/site.css', data: 'body{}' }, { name: 'r/README.md', data: 'x' }]),
  };
  const ctx = { storage, repositories, db: { forInstance: () => ({ collection: () => links }) } };
  const instance = { id: 's1', config: { source: 'file-manager:src', rootPath: 'www' } };
  const user = { _id: 'u1', role: 'operator' };
  const input = { source: 'gitea:g1', repo: 'o/r', subdir: 'public' };

  await assert.rejects(publishRepository(ctx, instance, input, user, { role: 'operator' }), { code: 'source_read_only' });
  await assert.rejects(publishRepository(ctx, instance, { ...input, subdir: '../x' }, user, { role: 'admin' }), { code: 'invalid_folder' });
  assert.equal(await getLink(ctx, instance), null);
  await assert.rejects(republish(ctx, instance, { role: 'admin' }), { code: 'no_repository_link' });

  const done = await publishRepository(ctx, instance, input, user, { role: 'admin' });
  assert.equal(done.files, 2);
  assert.equal(await fs.readFile(path.join(dir, 'www/index.html'), 'utf8'), 'v1');
  assert.equal(await fs.readFile(path.join(dir, 'www/css/site.css'), 'utf8'), 'body{}');

  await fs.writeFile(path.join(dir, 'www/manuel.txt'), 'gardé');
  version = 'v2'; actors.length = 0;
  await republish(ctx, instance, { role: 'admin' });
  assert.deepEqual(actors, [null], 'liaison enregistrée : usage système du dépôt');
  assert.equal(await fs.readFile(path.join(dir, 'www/index.html'), 'utf8'), 'v2');
  assert.equal(await fs.readFile(path.join(dir, 'www/manuel.txt'), 'utf8'), 'gardé');
});
