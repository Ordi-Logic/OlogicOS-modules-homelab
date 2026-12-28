import { devices, deviceOf } from './store.js';
import { entityOf } from './telemetry.js';

// Présence : un téléphone silencieux passe « degraded » (et non `down`, qui déclencherait l'espacement des passages après échec).
export async function presence(instance, ctx) {
  const dev = await deviceOf(ctx, instance.id);
  if (!dev) return { status: 'degraded', error: 'NOT_PAIRED' };
  const limit = (Number(instance.config?.offlineAfterMin) || 120) * 60_000;
  const online = Date.now() - new Date(dev.lastSeenAt ?? 0).getTime() <= limit;
  if (!online && dev.online !== false) {
    await devices(ctx).updateOne({ instanceId: instance.id }, { $set: { online: false } });
    ctx.events.emit('mobile-devices.offline', { entity: entityOf(instance), name: instance.name }, { instanceId: instance.id, severity: 'info', persist: true });
  }
  return online ? { status: 'ok' } : { status: 'degraded', error: 'OFFLINE' };
}
