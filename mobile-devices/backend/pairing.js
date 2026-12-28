// Appairage : un compte connecté crée un code à usage unique (affiché en QR) ; l'application l'échange contre un jeton d'appareil.
import { devices, pairings, hash, newSecret } from './store.js';
import { entityOf } from './telemetry.js';
import { policyOf } from './policy.js';

export const CODE_TTL_MS = 5 * 60_000;
const fail = (code, statusCode) => Object.assign(new Error(code), { code, statusCode });

/** Adresse que le téléphone devra joindre : origine https seulement. */
export function serverUrl(value) {
  let u;
  try { u = new URL(value); } catch { throw fail('INVALID_URL', 400); }
  if (u.protocol !== 'https:' || u.username || u.password) throw fail('INVALID_URL', 400);
  return u.origin;
}

/** Compte qui peut posséder un téléphone : actif, pas un compte de service, rôle d'action et module autorisé. */
export async function ownerOk(ctx, ownerId) {
  const u = await ctx.users.resolve(ownerId);
  return !!u && u.isActive && !u.serviceOnly && ['admin', 'operator'].includes(u.role)
    && (u.role === 'admin' || u.allowedModules === '*' || u.allowedModules.includes(ctx.moduleId));
}

export async function createPairing(ctx, userId, url, now = Date.now()) {
  const origin = serverUrl(url);
  const code = newSecret(24);
  const expiresAt = new Date(now + CODE_TTL_MS);
  await pairings(ctx).deleteMany({ userId }); // un seul code valide par compte
  await pairings(ctx).insertOne({ codeHash: hash(code), userId, expiresAt });
  return { payload: JSON.stringify({ v: 1, url: origin, code }), expiresAt: expiresAt.toISOString() };
}

async function createInstance(ctx, name, ownerId) {
  for (let i = 1; ; i += 1) {
    try { return await ctx.instances.create({ name: i === 1 ? name : `${name} (${i})`, config: {}, ownerId }); }
    catch (e) { if (e?.statusCode !== 409 || i >= 20) throw e; }
  }
}

export async function pair(ctx, { code, name, device = {} }, now = Date.now()) {
  // Consommation atomique : un code ne sert qu'une fois, même en cas d'appels simultanés.
  const found = await pairings(ctx).findOneAndDelete({ codeHash: hash(code), expiresAt: { $gt: new Date(now) } });
  const row = found?.value ?? found;
  if (!row || !(await ownerOk(ctx, row.userId))) throw fail('INVALID_CODE', 401);
  const label = (name ?? '').trim() || [device.manufacturer, device.model].filter(Boolean).join(' ').trim() || 'Android';
  const instance = await createInstance(ctx, label.slice(0, 80), row.userId);
  const token = newSecret();
  try {
    await devices(ctx).insertOne({ instanceId: instance.id, ownerId: row.userId, tokenHash: hash(token), device, pairedAt: new Date(now), lastSeenAt: new Date(now), online: true });
  } catch (e) {
    await ctx.instances.remove(instance.id).catch(() => {});
    throw e;
  }
  ctx.events.emit('mobile-devices.paired', { entity: entityOf(instance), name: instance.name }, { instanceId: instance.id, severity: 'info', persist: true });
  return { token, deviceId: instance.id, name: instance.name, telemetryMin: Number(instance.config?.telemetryMin) || 15, policy: policyOf(instance) };
}

/** Jeton d'appareil (Bearer) → { dev, instance }. 401 uniforme : inconnu, révoqué ou propriétaire désactivé. */
export async function authenticate(ctx, header) {
  const m = /^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(typeof header === 'string' ? header : '');
  const dev = m ? await devices(ctx).findOne({ tokenHash: hash(m[1]) }) : null;
  const instance = dev ? await ctx.getInstance(dev.instanceId).catch(() => null) : null;
  if (!instance || !(await ownerOk(ctx, dev.ownerId))) throw fail('unauthorized', 401);
  if (!instance.enabled) throw fail('disabled', 403);
  return { dev, instance };
}
