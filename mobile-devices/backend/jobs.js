import { devices, deviceOf } from './store.js';
import { entityOf } from './telemetry.js';
import { updateInfo } from './release.js';
import { sendUpdate } from './commands.js';

const REPROPOSE_MS = 86_400_000;

/** Mise à jour automatique : une proposition par jour et par version, ce qui couvre aussi un téléchargement raté. */
async function propose(instance, ctx, dev, { hub, releases }) {
  const latest = await releases.latest();
  const info = updateInfo(dev, latest);
  if (!info.available || !info.supported) return;
  const last = dev.updateProposed;
  if (last?.version === info.latest && Date.now() - new Date(last.at).getTime() < REPROPOSE_MS) return;
  try {
    await sendUpdate(ctx, hub, releases, instance, undefined);
    await devices(ctx).updateOne({ instanceId: instance.id }, { $set: { updateProposed: { version: info.latest, at: new Date() } } });
  } catch (e) {
    ctx.logger?.warn?.({ err: e?.code ?? 'error' }, 'mobile-devices: mise à jour non proposée');
  }
}

// Présence : un téléphone silencieux passe « degraded » (et non `down`, qui déclencherait l'espacement des passages après échec).
export async function presence(instance, ctx, _opts, updates) {
  const dev = await deviceOf(ctx, instance.id);
  if (!dev) return { status: 'degraded', error: 'NOT_PAIRED' };
  const limit = (Number(instance.config?.offlineAfterMin) || 120) * 60_000;
  const online = Date.now() - new Date(dev.lastSeenAt ?? 0).getTime() <= limit;
  if (!online && dev.online !== false) {
    await devices(ctx).updateOne({ instanceId: instance.id }, { $set: { online: false } });
    ctx.events.emit('mobile-devices.offline', { entity: entityOf(instance), name: instance.name }, { instanceId: instance.id, severity: 'info', persist: true });
  }
  if (online && updates && instance.config?.autoUpdate === true) await propose(instance, ctx, dev, updates);
  return online ? { status: 'ok' } : { status: 'degraded', error: 'OFFLINE' };
}
