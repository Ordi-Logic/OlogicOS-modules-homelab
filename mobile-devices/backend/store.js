// Collections : `devices` (un par téléphone appairé : hash du jeton, dernier état), `samples` (historique, TTL), `pairings` (codes à usage unique), `messages` (file d'envoi vers le téléphone, voir hub.js), `shares` (stockages associés, voir files.js).
import { createHash, randomBytes } from 'node:crypto';

export const hash = (s) => createHash('sha256').update(String(s)).digest('hex');
export const newSecret = (bytes = 32) => randomBytes(bytes).toString('base64url');

export const devices = (ctx) => ctx.db.collection('devices');
export const samples = (ctx) => ctx.db.collection('samples');
export const pairings = (ctx) => ctx.db.collection('pairings');

export async function ensureIndexes(ctx) {
  try {
    await devices(ctx).createIndex({ tokenHash: 1 }, { unique: true });
    await devices(ctx).createIndex({ instanceId: 1 }, { unique: true });
    await samples(ctx).createIndex({ instanceId: 1, at: -1 });
    await samples(ctx).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // rétention propre à chaque instance
    await ctx.db.collection('messages').createIndex({ instanceId: 1, createdAt: 1 });
    await ctx.db.collection('zones').createIndex({ instanceId: 1 });
    await ctx.db.collection('shares').createIndex({ instanceId: 1, order: 1 });
    await ctx.db.collection('messages').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await pairings(ctx).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  } catch (e) {
    ctx.logger?.warn?.({ err: e?.code ?? 'error' }, 'mobile-devices: index non créés');
  }
}

export const deviceOf = (ctx, instanceId) => devices(ctx).findOne({ instanceId: String(instanceId) });

/** Vue renvoyée au client : jamais le hash du jeton, la position (route dédiée), le nom du Wi-Fi ni l'adresse IP. */
export function snapshot(dev) {
  if (!dev) return { paired: false, online: false, lastSeenAt: null, device: null, battery: null, storage: null, network: null, usage: null };
  const { ssid, ip, ...network } = dev.last?.network ?? {};
  return {
    network: dev.last?.network ? network : null, usage: dev.last?.usage ?? null,
    paired: true, online: dev.online === true, pairedAt: dev.pairedAt, lastSeenAt: dev.lastSeenAt ?? null,
    device: dev.device ?? null, battery: dev.last?.battery ?? null, storage: dev.last?.storage ?? null,
  };
}
