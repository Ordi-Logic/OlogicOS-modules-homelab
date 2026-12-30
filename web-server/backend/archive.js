// Extraction d'une archive de dépôt (ZIP, dossier racine unique) : tout est contrôlé AVANT la première écriture.
// Chemins relatifs sans `..`, liens symboliques refusés, fichiers cachés ignorés (sauf `.well-known`), tailles bornées.
import { inflateRawSync } from 'node:zlib';

export const MAX_FILES = 5000;
export const MAX_FILE = 25 * 1024 * 1024;
export const MAX_TOTAL = 200 * 1024 * 1024;
const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export class ArchiveError extends Error {
  constructor(code) { super(code); this.code = code; this.statusCode = 400; }
}
const fail = (code = 'invalid_archive') => { throw new ArchiveError(code); };

function checkPath(name) {
  // eslint-disable-next-line no-control-regex
  if (!name || /[\x00-\x1f\x7f\\]/.test(name) || name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.split('/').includes('..')) fail('unsafe_archive');
}

/** Répertoire central → [{ name, size, csize, method, offset }] (fichiers seulement). */
function entries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) fail();
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i -= 1) if (buf.readUInt32LE(i) === EOCD) { end = i; break; }
  if (end < 0) fail();
  const count = buf.readUInt16LE(end + 10);
  let off = buf.readUInt32LE(end + 16);
  if (count === 0xffff || off === 0xffffffff) fail('archive_too_big');
  const out = [];
  for (let n = 0; n < count; n += 1) {
    if (off + 46 > end || buf.readUInt32LE(off) !== CENTRAL) fail();
    const madeBy = buf.readUInt8(off + 5);
    const mode = buf.readUInt32LE(off + 38) >>> 16;
    const nameLen = buf.readUInt16LE(off + 28);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    if (buf.readUInt16LE(off + 8) & 1) fail();
    checkPath(name);
    if (madeBy === 3 && (mode & 0o170000) === 0o120000) fail('unsafe_archive');
    if (!name.endsWith('/')) out.push({ name, method: buf.readUInt16LE(off + 10), csize: buf.readUInt32LE(off + 20), size: buf.readUInt32LE(off + 24), offset: buf.readUInt32LE(off + 42) });
    off += 46 + nameLen + buf.readUInt16LE(off + 30) + buf.readUInt16LE(off + 32);
  }
  return out;
}

/**
 * Fichiers à publier : [{ path, data() }], relatifs au sous-dossier `subdir` du dépôt ('' = tout). La décompression est
 * faite fichier par fichier, à la demande.
 */
export function siteFiles(buf, subdir = '') {
  const all = entries(buf);
  const top = all[0]?.name.split('/')[0];
  const root = top && all.every((e) => e.name.startsWith(`${top}/`)) ? `${top}/` : '';
  const prefix = root + (subdir ? `${subdir}/` : '');
  const picked = all.filter((e) => e.name.startsWith(prefix))
    .map((e) => ({ ...e, path: e.name.slice(prefix.length).split('/').filter((s) => s && s !== '.').join('/') }))
    .filter((e) => e.path && !e.path.split('/').some((s) => s.startsWith('.') && s !== '.well-known'));
  if (!picked.length) fail('empty_folder');
  if (picked.length > MAX_FILES || picked.reduce((n, e) => n + e.size, 0) > MAX_TOTAL || picked.some((e) => e.size > MAX_FILE)) fail('archive_too_big');
  return picked.map((e) => ({
    path: e.path,
    data() {
      const o = e.offset;
      if (o + 30 > buf.length || buf.readUInt32LE(o) !== LOCAL) fail();
      const start = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28);
      const raw = buf.subarray(start, start + e.csize);
      if (raw.length !== e.csize) fail();
      if (e.method === 0) return raw.length === e.size ? raw : fail();
      if (e.method !== 8) return fail();
      let out;
      try { out = inflateRawSync(raw, { maxOutputLength: e.size + 1 }); } catch { return fail(); }
      return out.length === e.size ? out : fail();
    },
  }));
}
