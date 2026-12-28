// Mises à jour de l'application Android : dernière release `android-vX.Y.Z` d'OlogicOS, récupérée par le serveur et servie
// au téléphone. Hôtes fixes ; l'empreinte publiée par GitHub est vérifiée avant de servir l'APK.
import { createHash } from 'node:crypto';

const REPO = 'Ordi-Logic/OlogicOS';
const LIST_URL = `https://api.github.com/repos/${REPO}/releases?per_page=100`;
const ASSET_PREFIX = `https://github.com/${REPO}/releases/download/`;
/** Première version de l'application qui sait installer une mise à jour (les précédentes ignorent le message). */
export const MIN_UPDATABLE = '0.4.0';
export const APK_MAX = 30 * 1024 * 1024;
const FRESH_MS = 6 * 3_600_000;
const RETRY_MS = 5 * 60_000;
const VERSION = /^(\d{1,4})\.(\d{1,2})\.(\d{1,2})$/;
const fail = (code, statusCode) => Object.assign(new Error(code), { code, statusCode });

/** > 0 si `a` est plus récente que `b` ; null si l'une des deux n'est pas une version `X.Y.Z`. */
export function compareVersions(a, b) {
  const [x, y] = [VERSION.exec(a ?? ''), VERSION.exec(b ?? '')];
  if (!x || !y) return null;
  for (let i = 1; i <= 3; i += 1) if (x[i] !== y[i]) return Number(x[i]) - Number(y[i]);
  return 0;
}

/** Ce que la console affiche pour un téléphone, d'après la version qu'il annonce. */
export function updateInfo(dev, latest) {
  const current = dev?.device?.appVersion;
  return {
    latest: latest?.version ?? null,
    available: (compareVersions(latest?.version, current) ?? 0) > 0,
    supported: (compareVersions(current, MIN_UPDATABLE) ?? -1) >= 0,
  };
}

function pick(list) {
  let best = null;
  for (const r of Array.isArray(list) ? list : []) {
    const version = /^android-v(.+)$/.exec(r?.tag_name ?? '')?.[1];
    if (r.draft || r.prerelease || !VERSION.test(version ?? '') || (best && compareVersions(version, best.version) <= 0)) continue;
    const asset = (r.assets ?? []).find((a) => a.name?.endsWith('.apk') && a.browser_download_url?.startsWith(ASSET_PREFIX));
    const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? '')?.[1];
    if (sha256 && asset.size > 0 && asset.size <= APK_MAX) best = { version, size: asset.size, sha256, url: asset.browser_download_url };
  }
  return best;
}

/** Adresse de redirection acceptée : HTTPS vers le stockage de fichiers de GitHub seulement. */
function redirection(location) {
  let u;
  try { u = new URL(location); } catch { return null; }
  return u.protocol === 'https:' && !u.username && !u.port && u.hostname.endsWith('.githubusercontent.com') ? u.href : null;
}

export function createReleases(ctx, { now = Date.now } = {}) {
  let found = null;
  let nextCheck = 0;
  let checking = null;
  let file = null; // { sha256, body } : un seul APK en mémoire
  let downloading = null;
  let failedUntil = 0;

  const get = (url, opts) => ctx.connectors.rest.request({ url, ...opts, headers: { 'user-agent': 'OlogicOS-mobile-devices', ...opts.headers } });

  /** Dernière version publiée, ou null (GitHub injoignable : la dernière connue est gardée). */
  async function latest() {
    if (now() < nextCheck) return found;
    checking ??= (async () => {
      try {
        const res = await get(LIST_URL, { responseType: 'json', timeoutMs: 8000, headers: { accept: 'application/vnd.github+json' } });
        if (!res.ok) throw fail('UPSTREAM', 502);
        found = pick(res.body);
        nextCheck = now() + FRESH_MS;
      } catch (e) {
        nextCheck = now() + RETRY_MS;
        ctx.logger?.warn?.({ err: e?.code ?? 'error' }, 'mobile-devices: versions de l’application non lues');
      }
    })().finally(() => { checking = null; });
    await checking;
    return found;
  }

  async function download(release) {
    let url = release.url;
    for (let hop = 0; hop < 3; hop += 1) {
      const res = await get(url, { responseType: 'buffer', timeoutMs: 120_000, maxBytes: APK_MAX, headers: { accept: 'application/octet-stream' } });
      if (res.status >= 300 && res.status < 400) {
        url = redirection(res.headers.location);
        if (!url) break;
        continue;
      }
      if (!res.ok || createHash('sha256').update(res.body).digest('hex') !== release.sha256) break;
      return res.body;
    }
    throw fail('APK_UNAVAILABLE', 502);
  }

  /** APK de la dernière version : `{ version, size, sha256, body }`. */
  async function apk() {
    const release = await latest();
    if (!release) throw fail('APK_UNAVAILABLE', 502);
    if (file?.sha256 !== release.sha256) {
      if (!downloading) {
        if (now() < failedUntil) throw fail('APK_UNAVAILABLE', 502);
        downloading = download(release)
          .then((body) => { file = { sha256: release.sha256, body }; })
          .catch(() => { failedUntil = now() + RETRY_MS; throw fail('APK_UNAVAILABLE', 502); })
          .finally(() => { downloading = null; });
      }
      await downloading;
    }
    return { version: release.version, size: release.size, sha256: release.sha256, body: file.body };
  }

  return { latest, apk };
}
