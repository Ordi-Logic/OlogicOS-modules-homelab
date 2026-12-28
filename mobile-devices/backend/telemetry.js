// Réception des mesures d'un téléphone : historique, dernier état et alertes sur franchissement de seuil.
import { devices, samples } from './store.js';
import { policyOf, filterSample } from './policy.js';
import { evaluate, listZones } from './zones.js';

const MAX_SKEW_MS = 5 * 60_000;
export const DEFAULTS = { lowStorage: 10, lowBattery: 15, historyDays: 30, dataQuota: 80 };

const str = (max) => ({ type: 'string', maxLength: max });
export const deviceSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    manufacturer: str(60), model: str(80), androidVersion: str(20), appVersion: str(20),
    // Catégories réellement partagées (consentement ET permission Android).
    collect: { type: 'object', additionalProperties: false, properties: { location: { type: 'boolean' }, network: { type: 'boolean' }, usage: { type: 'boolean' } } },
  },
};
const num = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const locationSchema = { type: 'object', required: ['lat', 'lon', 'accuracy'], additionalProperties: false, properties: { lat: num(-90, 90), lon: num(-180, 180), accuracy: num(0, 100_000) } };
const networkSchema = {
  type: 'object', required: ['type'], additionalProperties: false,
  properties: { type: { enum: ['wifi', 'cellular', 'other', 'none'] }, operator: str(60), generation: { enum: ['2g', '3g', '4g', '5g'] }, level: num(0, 4), ssid: str(64), ip: str(45) },
};
const usageSchema = { type: 'object', required: ['since', 'mobileBytes', 'wifiBytes'], additionalProperties: false, properties: { since: str(40), mobileBytes: num(0, 1e15), wifiBytes: num(0, 1e15) } };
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
          tz: num(-900, 900), // décalage local en minutes, pour la plage horaire
          location: locationSchema, network: networkSchema, usage: usageSchema,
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
  const policy = policyOf(instance);
  const list = accept(body.samples, historyDays, now).map((s) => filterSample(s, policy));
  for (const s of list) {
    await samples(ctx).updateOne(
      { instanceId: instance.id, at: s.at }, // renvoi d'un lot : pas de doublon
      { $set: { instanceId: instance.id, at: s.at, battery: s.battery ?? null, storage: s.storage ?? null, location: s.location ?? null, network: s.network ?? null, usage: s.usage ?? null, expiresAt: new Date(s.at.getTime() + historyDays * 86_400_000) } },
      { upsert: true },
    );
  }

  const set = { lastSeenAt: new Date(now), online: true };
  if (body.device) set.device = { ...dev.device, ...body.device };
  // Partage retiré sur le téléphone ou dans la console : la dernière position n'est plus montrée.
  const forgotten = body.device?.collect?.location === false || !policy.location;
  const newest = list.at(-1);
  const events = [];
  // Un lot ancien arrivé en retard ne recouvre pas un état plus récent.
  if (newest && (!dev.last?.at || newest.at >= new Date(dev.last.at))) {
    const last = {
      at: newest.at, battery: newest.battery ?? dev.last?.battery ?? null, storage: newest.storage ?? dev.last?.storage ?? null,
      network: newest.network ?? null, usage: newest.usage ?? dev.last?.usage ?? null,
    };
    set.last = last;
    // Dernière position connue : la plus récente du lot (hors plage horaire, l'ancienne reste, datée).
    const fix = list.filter((s) => s.location).at(-1);
    if (fix && (!dev.position?.at || fix.at >= new Date(dev.position.at))) {
      set.position = { ...fix.location, at: fix.at };
      const { state, changes } = evaluate(await listZones(ctx, instance.id).then((z) => z.map((x) => ({ ...x, zid: x.id }))), fix.location, dev.zoneState);
      set.zoneState = state;
      for (const c of changes) events.push([c.inside ? 'mobile-devices.zone_enter' : 'mobile-devices.zone_exit', { zone: c.zone }, 'info']);
    }
    const quota = Number(instance.config?.dataQuotaGb) || 0;
    if (quota && newest.usage) {
      const pctOfQuota = Math.round((newest.usage.mobileBytes / (quota * 1e9)) * 100);
      const threshold = Number(await ctx.getInstanceAlertThreshold(instance.id, 'mobile-devices.data_quota')) || DEFAULTS.dataQuota;
      set.dataQuota = pctOfQuota >= threshold;
      if (set.dataQuota && !dev.dataQuota) events.push(['mobile-devices.data_quota', { value: pctOfQuota, threshold }]);
    }
    const storageMin = Number(await ctx.getInstanceAlertThreshold(instance.id, 'mobile-devices.low_storage')) || DEFAULTS.lowStorage;
    const batteryMin = Number(await ctx.getInstanceAlertThreshold(instance.id, 'mobile-devices.low_battery')) || DEFAULTS.lowBattery;
    const pct = freePct(last.storage);
    set.lowStorage = pct !== null && pct < storageMin;
    set.lowBattery = !!last.battery && !last.battery.charging && last.battery.level < batteryMin;
    if (set.lowStorage && !dev.lowStorage) events.push(['mobile-devices.low_storage', { value: pct, threshold: storageMin }]);
    if (set.lowBattery && !dev.lowBattery) events.push(['mobile-devices.low_battery', { value: last.battery.level, threshold: batteryMin }]);
  }
  if (forgotten) Object.assign(set, { position: null, zoneState: {} });
  await devices(ctx).updateOne({ instanceId: instance.id }, { $set: set });

  const base = { entity: entityOf(instance), name: instance.name };
  if (dev.online === false) ctx.events.emit('mobile-devices.online', base, { instanceId: instance.id, severity: 'info' });
  for (const [type, extra, severity = 'warning'] of events) ctx.events.emit(type, { ...base, ...extra }, { instanceId: instance.id, severity, persist: true });
  ctx.events.emit('mobile-devices.sample', { at: new Date(now).toISOString() }, { instanceId: instance.id, severity: 'info' });
  return list.length;
}
