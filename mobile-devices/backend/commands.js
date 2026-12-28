// Commandes envoyées à un téléphone depuis la console ou l'IA.
import { deviceOf } from './store.js';
import { policyOf } from './policy.js';
import { updateInfo } from './release.js';

export const MESSAGE_MAX = 500;
const fail = (code, statusCode) => Object.assign(new Error(code), { code, statusCode });

/** `principal` MCP sans compte (clé d'API, système) : droits déjà bornés par le cœur. */
export function mayCommand(principal, instance) {
  return !principal?.userId || principal.role === 'admin' || String(instance.ownerId ?? '') === String(principal.userId);
}

async function send(ctx, hub, instance, principal, kind, data) {
  if (!mayCommand(principal, instance)) throw fail('FORBIDDEN', 403);
  if (!instance.enabled) throw fail('DISABLED', 409);
  if (!(await deviceOf(ctx, instance.id))) throw fail('NOT_PAIRED', 409);
  return hub.enqueue(instance.id, kind, data);
}

export const sendRing = (ctx, hub, instance, principal) => send(ctx, hub, instance, principal, 'ring', {});

/** Demande une position immédiate ; le téléphone ne répond que s'il la partage et que l'heure est dans la plage. */
export async function sendLocate(ctx, hub, instance, principal) {
  if (!policyOf(instance).location) throw fail('LOCATION_DISABLED', 409);
  return send(ctx, hub, instance, principal, 'locate', {});
}

/** Propose la dernière version au téléphone ; l'APK est récupéré avant, pour échouer ici plutôt que sur le téléphone. */
export async function sendUpdate(ctx, hub, releases, instance, principal) {
  if (!mayCommand(principal, instance)) throw fail('FORBIDDEN', 403);
  const dev = await deviceOf(ctx, instance.id);
  if (!dev) throw fail('NOT_PAIRED', 409);
  const info = updateInfo(dev, await releases.latest());
  if (!info.available) throw fail('NO_UPDATE', 409);
  if (!info.supported) throw fail('APP_TOO_OLD', 409);
  const { version, size, sha256 } = await releases.apk();
  return send(ctx, hub, instance, principal, 'update', { version, size, sha256 });
}

export async function sendMessage(ctx, hub, instance, principal, text) {
  const value = typeof text === 'string' ? text.trim() : '';
  if (!value || value.length > MESSAGE_MAX) throw fail('INVALID_MESSAGE', 400);
  return send(ctx, hub, instance, principal, 'message', { text: value });
}
