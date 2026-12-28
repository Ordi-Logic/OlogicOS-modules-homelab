// Réception des mesures d'un téléphone : historique, dernier état et alertes sur franchissement de seuil.
import { devices, samples } from './store.js';

const MAX_SKEW_MS = 5 * 60_000;
export const DEFAULTS = { lowStorage: 10, lowBattery: 15, historyDays: 30 };

const str = (max) => ({ type: 'string', maxLength: max });
export const deviceSchema = {
  type: 'object', additionalProperties: false,
  properties: { manufacturer: str(60), model: str(80), androidVersion: str(20), appVersion: str(20) },
};
export const telemetrySchema = {
  type: 'object', required: ['samples'], additionalProperties: false,
  properties: {
    device: deviceSchema,
    samples: {
      type: 'array', minItems: 1, maxItems: 100, // lot : mesures gardées pendant une coupure réseau
      items: {
        type: 'object', required: ['at'], additionalProperties: false,
        properties: {
          at: str(40),
          battery: { type: 'object', required: ['level'], additionalProperties: false, properties: { level: { type: 'number', minimum: 0, maximum: 100 }, charging: { type: 'boolean' } } },
          storage: { type: 'object', required: ['freeBytes', 'totalBytes'], additionalProperties: false, properties: { freeBytes: { type: 'number', minimum: 0 }, totalBytes: { type: 'number', minimum: 1 } } },
        },
      },
    },
  },
};

export const freePct = (storage) => (storage ? Math.round((storage.freeBytes / storage.totalBytes) * 1000) / 10 : null);

/** Écarte les mesures datées du futur ou plus vieilles que la rétention ; tri chronologique. */
export function accept(list, historyDays, now = Date.now()) {
  return list
    .map((s) => ({ ...s, at: new Date(s.at) }))
    .filter((s) => Number.isFinite(s.at.getTime()) && s.at.getTime() <= now + MAX_SKEW_MS && s.at.getTime() > now - historyDays * 86_400_000)
    .sort((a, b) => a.at - b.at);
}

export const entityOf = (instance) => ({ type: 'mobile-device', id: instance.id, name: instance.name });

export async function applyTelemetry(ctx, instance, dev, body, now = Date.now()) {
  const historyDays = Number(instance.config?.historyDays) || DEFAULTS.historyDays;
  const list = accept(body.samples, historyDays, now);
  for (const s of list) {
    await samples(ctx).updateOne(
      { instanceId: instance.id, at: s.at }, // renvoi d'un lot : pas de doublon
      { $set: { instanceId: instance.id, at: s.at, battery: s.battery ?? null, storage: s.storage ?? null, expiresAt: new Date(s.at.getTime() + historyDays * 86_400_000) } },
      { upsert: true },
    );
  }

  const set = { lastSeenAt: new Date(now), online: true };
  if (body.device) set.device = { ...dev.device, ...body.device };
  const newest = list.at(-1);
  const events = [];
  // Un lot ancien arrivé en retard ne recouvre pas un état plus récent.
  if (newest && (!dev.last?.at || newest.at >= new Date(dev.last.at))) {
    const last = { at: newest.at, battery: newest.battery ?? dev.last?.battery ?? null, storage: newest.storage ?? dev.last?.storage ?? null };
    set.last = last;
    const storageMin = Number(await ctx.getInstanceAlertThreshold(instance.id, 'mobile-devices.low_storage')) || DEFAULTS.lowStorage;
    const batteryMin = Number(await ctx.getInstanceAlertThreshold(instance.id, 'mobile-devices.low_battery')) || DEFAULTS.lowBattery;
    const pct = freePct(last.storage);
    set.lowStorage = pct !== null && pct < storageMin;
    set.lowBattery = !!last.battery && !last.battery.charging && last.battery.level < batteryMin;
    if (set.lowStorage && !dev.lowStorage) events.push(['mobile-devices.low_storage', { value: pct, threshold: storageMin }]);
    if (set.lowBattery && !dev.lowBattery) events.push(['mobile-devices.low_battery', { value: last.battery.level, threshold: batteryMin }]);
  }
  await devices(ctx).updateOne({ instanceId: instance.id }, { $set: set });

  const base = { entity: entityOf(instance), name: instance.name };
  if (dev.online === false) ctx.events.emit('mobile-devices.online', base, { instanceId: instance.id, severity: 'info' });
  for (const [type, extra] of events) ctx.events.emit(type, { ...base, ...extra }, { instanceId: instance.id, severity: 'warning', persist: true });
  ctx.events.emit('mobile-devices.sample', { at: new Date(now).toISOString() }, { instanceId: instance.id, severity: 'info' });
  return list.length;
}
