// Fond de carte : les tuiles sont relayées et mises en cache par le serveur. Le navigateur ne contacte jamais le fournisseur,
// qui ne voit que l'adresse du serveur et les zones regardées.
export const DEFAULT_TILES = { tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap' };
const CACHE_MS = 7 * 86_400_000; // minimum demandé par la politique d'usage d'OpenStreetMap
const CACHE_MAX = 600;
const fail = (code, statusCode) => Object.assign(new Error(code), { code, statusCode });
const settings = (ctx) => ctx.db.collection('settings');

export function checkTileUrl(value) {
  if (!['{z}', '{x}', '{y}'].every((p) => value.includes(p))) throw fail('INVALID_URL', 400);
  let u;
  try { u = new URL(value.replace(/\{[zxy]\}/g, '0')); } catch { throw fail('INVALID_URL', 400); }
  if (u.protocol !== 'https:' || u.username || u.password) throw fail('INVALID_URL', 400);
  return value;
}

export function createTiles(ctx, { now = Date.now } = {}) {
  const cache = new Map(); // « z/x/y » → { at, body, type } ; ordre d'insertion = ancienneté d'usage

  const current = async () => {
    const row = await settings(ctx).findOne({ key: 'tiles' });
    return { tileUrl: row?.tileUrl || DEFAULT_TILES.tileUrl, attribution: row?.attribution ?? DEFAULT_TILES.attribution };
  };

  return {
    current,
    async save({ tileUrl, attribution }) {
      const value = { tileUrl: checkTileUrl(tileUrl), attribution: attribution.trim().slice(0, 120) };
      await settings(ctx).updateOne({ key: 'tiles' }, { $set: { key: 'tiles', ...value } }, { upsert: true });
      cache.clear();
      return value;
    },
    async get(z, x, y) {
      const max = 2 ** z;
      if (z < 0 || z > 19 || x < 0 || y < 0 || x >= max || y >= max) throw fail('not_found', 404);
      const key = `${z}/${x}/${y}`;
      const hit = cache.get(key);
      cache.delete(key);
      if (hit && now() - hit.at < CACHE_MS) { cache.set(key, hit); return hit; }
      const { tileUrl } = await current();
      const url = tileUrl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
      let res;
      try {
        res = await ctx.connectors.rest.request({ url, responseType: 'buffer', timeoutMs: 10_000, maxBytes: 1_000_000, headers: { 'user-agent': 'OlogicOS-mobile-devices', accept: 'image/*' } });
      } catch { throw fail('TILE_UNAVAILABLE', 502); }
      const type = String(res.headers['content-type'] ?? '').split(';')[0];
      if (!res.ok || !/^image\/(png|jpeg|webp)$/.test(type)) throw fail('TILE_UNAVAILABLE', 502);
      const tile = { at: now(), body: res.body, type };
      cache.set(key, tile);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      return tile;
    },
  };
}
