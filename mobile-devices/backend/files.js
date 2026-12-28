// Échange de fichiers : la console associe des stockages à UN téléphone (`shares`), qui les lit (et y dépose) avec son jeton d'appareil.
// Droit effectif = minimum(partage, droit ACTUEL du propriétaire du téléphone), recalculé à chaque requête.
import { PassThrough } from 'node:stream';
import { authenticate } from './pairing.js';
import { entityOf } from './telemetry.js';
import { newSecret } from './store.js';

export const MAX_SHARES = 20;
const MAX_NAME_BYTES = 255;
const STATUS = { NOT_FOUND: 404, EXISTS: 409, NOT_DIR: 400, IS_DIR: 400, INVALID_INPUT: 400, FORBIDDEN: 403, READ_ONLY: 403, DISABLED: 409, NOT_CONFIGURED: 409, TOO_LARGE: 413, UNSUPPORTED: 422, QUOTA: 429, ABORTED: 409 };

export const shares = (ctx) => ctx.db.collection('shares');
const fail = (code) => Object.assign(new Error(code), { code, statusCode: STATUS[code] });
const rank = { read: 1, write: 2 };
const lower = (a, b) => ((rank[a] ?? 0) <= (rank[b] ?? 0) ? a : b);

export function checkName(name) {
  // eslint-disable-next-line no-control-regex
  if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[/\\\x00-\x1f\x7f]/.test(name) || Buffer.byteLength(name) > MAX_NAME_BYTES) throw fail('INVALID_INPUT');
  return name;
}

/** Chemin relatif → segments ; refuse `..`, `.`, `\` et les octets de contrôle (jamais « corrigés »). */
export function segments(path = '') {
  if (typeof path !== 'string' || path.length > 4096) throw fail('INVALID_INPUT');
  return path.split('/').filter(Boolean).map(checkName);
}

/** Module propriétaire d'une référence de stockage (`<module>:<instance>` ou `mount:<module>:…`) ; null pour le système et le SSH. */
const moduleOf = (ref) => {
  const [a, b] = ref.split(':');
  if (a === 'system' || a === 'ssh') return null;
  return a === 'mount' ? b : a;
};
const moduleAllowed = (user, ref) => {
  const m = moduleOf(ref);
  return !m || user.role === 'admin' || user.allowedModules === '*' || (user.allowedModules ?? []).includes(m);
};

/** Stockages qu'un compte atteint : `ref` → `{ name, type, access }`. */
async function reachable(ctx, user) {
  if (!user) return new Map();
  const list = await ctx.storage.list({ role: user.role });
  return new Map(list.filter((s) => moduleAllowed(user, s.ref)).map((s) => [s.ref, s]));
}

export async function listShares(ctx, instance, requester) {
  const rows = await shares(ctx).find({ instanceId: instance.id }).sort({ order: 1 }).toArray();
  const mine = await reachable(ctx, requester);
  const owner = await reachable(ctx, await ctx.users.resolve(instance.ownerId));
  return {
    shares: rows.map((s) => ({
      id: s.id, ref: s.ref, folder: s.folder, access: s.access,
      name: (mine.get(s.ref) ?? owner.get(s.ref))?.name ?? null,
      // Ce que le téléphone obtient réellement ; `none` : le propriétaire n'a pas (ou plus) de droit sur ce stockage.
      effective: owner.has(s.ref) ? lower(s.access, owner.get(s.ref).access) : 'none',
    })),
    storages: [...mine.values()].map(({ ref, name, type, access }) => ({ ref, name, type, access })),
  };
}

/** Remplace les partages. Un partage nouveau ou élargi exige que l'auteur ait lui-même ce droit ; l'existant peut être conservé ou réduit. */
export async function replaceShares(ctx, instance, requester, wanted) {
  const before = await shares(ctx).find({ instanceId: instance.id }).toArray();
  const mine = await reachable(ctx, requester);
  const next = [];
  for (const w of wanted) {
    const folder = segments(w.folder).join('/');
    if (next.some((s) => s.ref === w.ref && s.folder === folder)) throw fail('INVALID_INPUT');
    const old = before.find((s) => s.ref === w.ref && s.folder === folder);
    const kept = old && rank[w.access] <= rank[old.access];
    const own = mine.get(w.ref)?.access;
    if (!kept && !(rank[own] >= rank[w.access])) throw fail('FORBIDDEN');
    next.push({ id: old?.id ?? newSecret(12), instanceId: instance.id, ref: w.ref, folder, access: w.access, order: next.length });
  }
  await shares(ctx).deleteMany({ instanceId: instance.id });
  for (const s of next) await shares(ctx).insertOne(s);
  return next;
}

/** Partages visibles par le téléphone (droit effectif non nul). */
export async function deviceShares(ctx, { dev, instance }) {
  const rows = await shares(ctx).find({ instanceId: instance.id }).sort({ order: 1 }).toArray();
  const owner = await reachable(ctx, await ctx.users.resolve(dev.ownerId));
  return rows.filter((s) => owner.has(s.ref)).map((s) => ({
    id: s.id,
    name: s.folder ? `${owner.get(s.ref).name} / ${s.folder}` : owner.get(s.ref).name,
    access: lower(s.access, owner.get(s.ref).access),
  }));
}

/**
 * Aucun segment sous la racine du stockage ne doit être un lien : il ferait sortir du dossier partagé.
 * Le dernier segment est vérifié selon `leaf` (`dir` ou `file`).
 */
async function assertInside(h, parts, leaf) {
  for (let i = 1; i <= parts.length; i += 1) {
    const { type } = await h.stat(parts.slice(0, i).join('/'));
    const want = i === parts.length ? leaf : 'dir';
    if (type !== want) throw fail(type === 'dir' ? 'IS_DIR' : type === 'file' ? 'NOT_DIR' : 'NOT_FOUND');
  }
}

/** Ouvre le partage d'un téléphone. L'appelant ferme le handle. */
export async function openShare(ctx, { dev, instance }, shareId, { write = false } = {}) {
  const share = await shares(ctx).findOne({ id: String(shareId), instanceId: instance.id });
  const user = share ? await ctx.users.resolve(dev.ownerId) : null;
  if (!share || !user || !moduleAllowed(user, share.ref)) throw fail('NOT_FOUND');
  if (write && share.access !== 'write') throw fail('READ_ONLY');
  const handle = await ctx.storage.open({ role: user.role }, share.ref, { write });
  return { handle, share, root: segments(share.folder), access: lower(share.access, handle.access) };
}

export async function browse(ctx, who, shareId, path) {
  const { handle, root, access } = await openShare(ctx, who, shareId);
  try {
    const rel = segments(path);
    await assertInside(handle, [...root, ...rel], 'dir');
    const entries = (await handle.listAll([...root, ...rel].join('/')))
      .filter((e) => e.type === 'dir' || e.type === 'file')
      .map((e) => ({ name: e.name, type: e.type, size: e.size ?? null, modifiedAt: e.modifiedAt ?? null }));
    return { access, entries };
  } finally { await handle.close().catch(() => {}); }
}

/** Nom libre dans le dossier : « photo.jpg », puis « photo (2).jpg »… Le téléphone n'écrase jamais. */
export async function freeName(handle, dir, name) {
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let i = 1; i <= 100; i += 1) {
    const candidate = i === 1 ? name : `${stem} (${i})${ext}`;
    if (Buffer.byteLength(candidate) > MAX_NAME_BYTES) throw fail('INVALID_INPUT');
    try { await handle.stat([...dir, candidate].join('/')); } catch (e) {
      if (e.code === 'NOT_FOUND') return candidate;
      throw e;
    }
  }
  throw fail('EXISTS');
}

const disposition = (name) => `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;

export function createFileRoutes(ctx, { visible, canManage, operate, params, uid }) {
  const { router } = ctx;
  // Le corps d'un envoi est transmis en flux au pilote, jamais mis en mémoire.
  router.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));

  const send = (reply, e) => {
    if (e?.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: e.code ?? 'error' });
    const code = typeof e?.code === 'string' && /^[A-Z_]+$/.test(e.code) ? e.code : 'FAILED';
    if (!STATUS[code]) ctx.logger?.warn?.({ err: code }, 'mobile-devices: fichiers');
    return reply.code(STATUS[code] ?? 502).send({ error: code });
  };
  const trace = (instance, direction, storage, path) => ctx.events.emit('mobile-devices.file_transfer',
    { entity: entityOf(instance), name: instance.name, direction, storage, path: path.slice(0, 500) }, { instanceId: instance.id, severity: 'info', persist: true });
  const device = (max) => ({ logLevel: 'silent', config: { rateLimit: { max, timeWindow: '1 minute' } } });
  const str = (maxLength) => ({ type: 'string', maxLength });
  const query = (required, properties) => ({ querystring: { type: 'object', required, properties } });
  const where = { share: str(32), path: str(4096) };

  router.get('/instances/:id/shares', { preHandler: operate, schema: { params } }, async (req, reply) => {
    try { return await listShares(ctx, await visible(req, canManage), req.currentUser); } catch (e) { return send(reply, e); }
  });

  router.put('/instances/:id/shares', {
    preHandler: operate,
    schema: {
      params,
      body: {
        type: 'object', required: ['shares'], additionalProperties: false,
        properties: {
          shares: {
            type: 'array', maxItems: MAX_SHARES,
            items: { type: 'object', required: ['ref', 'access'], additionalProperties: false, properties: { ref: str(200), folder: str(1024), access: { type: 'string', enum: ['read', 'write'] } } },
          },
        },
      },
    },
  }, async (req, reply) => {
    try {
      const inst = await visible(req, canManage);
      const saved = await replaceShares(ctx, inst, req.currentUser, req.body.shares);
      router.audit?.(req, 'mobile-devices.shares', { target: { type: 'mobile-device', id: inst.id }, meta: { by: uid(req.currentUser), shares: saved.map((s) => `${s.ref}/${s.folder}:${s.access}`) } });
      return await listShares(ctx, inst, req.currentUser);
    } catch (e) { return send(reply, e); }
  });

  router.get('/device/files/shares', device(60), async (req, reply) => {
    try { return { shares: await deviceShares(ctx, await authenticate(ctx, req.headers.authorization)) }; } catch (e) { return send(reply, e); }
  });

  router.get('/device/files', { ...device(240), schema: query(['share'], where) }, async (req, reply) => {
    try {
      const who = await authenticate(ctx, req.headers.authorization);
      return await browse(ctx, who, req.query.share, req.query.path);
    } catch (e) { return send(reply, e); }
  });

  router.get('/device/files/content', { ...device(120), schema: query(['share', 'path'], where) }, async (req, reply) => {
    let handle = null;
    try {
      const who = await authenticate(ctx, req.headers.authorization);
      const opened = await openShare(ctx, who, req.query.share);
      handle = opened.handle;
      const parts = [...opened.root, ...segments(req.query.path)];
      if (parts.length === opened.root.length) throw fail('INVALID_INPUT');
      await assertInside(handle, parts, 'file');
      const { stream, size } = await handle.read(parts.join('/'));
      const h = handle;
      stream.once('close', () => { h.close().catch(() => {}); });
      trace(who.instance, 'download', opened.share.ref, parts.join('/'));
      reply.header('content-type', 'application/octet-stream').header('content-disposition', disposition(parts.at(-1))).header('cache-control', 'no-store');
      if (Number.isSafeInteger(size)) reply.header('content-length', size);
      return reply.send(stream);
    } catch (e) {
      await handle?.close().catch(() => {});
      return send(reply, e);
    }
  });

  router.post('/device/files/content', { ...device(120), schema: query(['share', 'name'], { ...where, name: str(255) }) }, async (req, reply) => {
    const raw = req.body;
    let handle = null;
    let stream = null;
    const ac = new AbortController();
    // Téléphone parti avant la fin du corps : l'écriture est annulée, rien n'apparaît sous le nom final.
    const gone = () => { if (!raw?.complete) ac.abort(); };
    try {
      // Authentification et droits avant de lire le moindre octet.
      const who = await authenticate(ctx, req.headers.authorization);
      if (!raw || typeof raw.pipe !== 'function') return reply.code(415).send({ error: 'INVALID_INPUT' });
      const opened = await openShare(ctx, who, req.query.share, { write: true });
      handle = opened.handle;
      const dir = [...opened.root, ...segments(req.query.path)];
      await assertInside(handle, dir, 'dir');
      const name = await freeName(handle, dir, checkName(req.query.name));
      const path = [...dir, name].join('/');
      // Le pilote lit un intermédiaire : s'il le détruit (erreur), la requête HTTP reste vivante et peut recevoir sa réponse.
      stream = new PassThrough();
      stream.on('error', () => {});
      raw.pipe(stream);
      reply.raw.once('close', gone);
      const size = Number(req.headers['content-length']);
      await handle.write(path, stream, { overwrite: false, size: Number.isSafeInteger(size) ? size : null, signal: ac.signal });
      trace(who.instance, 'upload', opened.share.ref, path);
      return reply.code(201).send({ name });
    } catch (e) {
      return send(reply, e);
    } finally {
      reply.raw.off('close', gone);
      if (stream) { raw.unpipe(stream); stream.destroy(); }
      raw?.resume?.(); // corps restant d'une requête refusée : lu et jeté, pour que la réponse parte
      await handle?.close().catch(() => {});
    }
  });

  router.post('/device/files/folder', {
    ...device(60), bodyLimit: 8192,
    schema: { body: { type: 'object', required: ['share', 'name'], additionalProperties: false, properties: { ...where, name: str(255) } } },
  }, async (req, reply) => {
    let handle = null;
    try {
      const who = await authenticate(ctx, req.headers.authorization);
      const opened = await openShare(ctx, who, req.body.share, { write: true });
      handle = opened.handle;
      const dir = [...opened.root, ...segments(req.body.path)];
      await assertInside(handle, dir, 'dir');
      await handle.mkdir([...dir, checkName(req.body.name)].join('/'));
      return reply.code(201).send({ name: req.body.name });
    } catch (e) {
      return send(reply, e);
    } finally { await handle?.close().catch(() => {}); }
  });
}
