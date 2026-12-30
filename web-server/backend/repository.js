// Publication d'un dépôt (module github / gitea) dans la source du site : action explicite d'un opérateur, hors du moteur de
// site (qui reste en lecture seule). Les fichiers sont copiés par-dessus ; ceux disparus du dépôt ne sont pas supprimés.
// Droits : dépôt vérifié par le cœur à la liaison, écriture avec les droits de l'appelant sur le stockage.
import { Readable } from 'node:stream';
import { readConfig } from './config.js';
import { siteFiles } from './archive.js';

export class PublishError extends Error {
  constructor(code, statusCode = 409) { super(code); this.code = code; this.statusCode = statusCode; }
}

const col = (ctx, instance) => ctx.db.forInstance(instance.id).collection('repository');
const busy = new Set();

export async function getLink(ctx, instance) {
  const doc = await col(ctx, instance).findOne({ key: 'site' });
  if (!doc) return null;
  const { source, repo, ref, sha, subdir, files, at } = doc;
  return { source, repo, ref, sha, subdir, files, at };
}

const cleanSubdir = (v) => {
  const parts = String(v ?? '').split('/').filter((s) => s && s !== '.');
  if (parts.some((s) => s === '..' || /[\\\x00-\x1f]/.test(s))) throw new PublishError('invalid_folder', 400);
  return parts.join('/');
};

async function write(ctx, instance, caller, archive, subdir) {
  const { cfg } = readConfig(instance.config);
  const files = siteFiles(archive, subdir);
  let handle;
  try { handle = await ctx.storage.open(caller, cfg.source, { write: true }); }
  catch (e) { throw new PublishError(e.code === 'READ_ONLY' ? 'source_read_only' : 'source_unavailable'); }
  const made = new Set();
  const mkdirs = async (dir) => {
    let at = '';
    for (const part of dir.split('/').filter(Boolean)) {
      at = at ? `${at}/${part}` : part;
      if (made.has(at)) continue;
      try { await handle.mkdir(at); } catch (e) { if (e.code !== 'EXISTS') throw e; }
      made.add(at);
    }
  };
  try {
    for (const file of files) {
      const path = [cfg.rootPath, file.path].filter(Boolean).join('/');
      await mkdirs(path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
      const data = file.data();
      await handle.write(path, Readable.from(data), { overwrite: true, size: data.length });
    }
  } catch (e) {
    if (e.statusCode) throw e;
    throw new PublishError('write_failed', 502);
  } finally { await handle.close?.(); }
  return files.length;
}

/** `actor` = principal des dépôts (`null` pour le redéploiement d'une liaison) ; `caller` = appelant du stockage. */
async function publish(ctx, instance, link, actor, caller) {
  const key = String(instance.id);
  if (busy.has(key)) throw new PublishError('publish_in_progress');
  busy.add(key);
  try {
    const commit = await ctx.repositories.resolve(link.source, link.repo, link.ref, actor);
    const archive = await ctx.repositories.archive(link.source, link.repo, commit.sha, actor);
    const files = await write(ctx, instance, caller, archive, link.subdir);
    const saved = { source: link.source, repo: link.repo, subdir: link.subdir, ...commit, files, at: new Date().toISOString() };
    await col(ctx, instance).updateOne({ key: 'site' }, { $set: { key: 'site', ...saved } }, { upsert: true });
    return saved;
  } finally { busy.delete(key); }
}

export async function publishRepository(ctx, instance, { source, repo, ref, subdir }, principal, caller) {
  if (!ctx.repositories) throw new PublishError('no_repository_link');
  return publish(ctx, instance, { source, repo, ref, subdir: cleanSubdir(subdir) }, principal, caller);
}

export async function republish(ctx, instance, caller) {
  const link = ctx.repositories ? await getLink(ctx, instance) : null;
  if (!link) throw new PublishError('no_repository_link');
  return publish(ctx, instance, link, null, caller);
}
