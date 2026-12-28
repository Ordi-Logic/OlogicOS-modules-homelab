// Ce que le serveur accepte d'un téléphone. Il peut restreindre la collecte, jamais l'imposer : chaque catégorie doit aussi être
// acceptée sur le téléphone. La plage horaire (heure locale du téléphone) s'applique à la position et au nom du réseau Wi-Fi.
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));

export function policyOf(instance) {
  const c = instance.config ?? {};
  const from = TIME.test(c.trackFrom ?? '') ? c.trackFrom : '';
  const to = TIME.test(c.trackTo ?? '') ? c.trackTo : '';
  return { location: c.shareLocation !== false, network: c.shareNetwork !== false, usage: c.shareUsage !== false, from: from && to ? from : '', to: from && to ? to : '' };
}

/** Sans plage : toujours. `from` > `to` : la plage passe minuit. */
export function inSchedule(policy, at, tzOffsetMin = 0) {
  if (!policy.from) return true;
  const local = (((Math.floor(at.getTime() / 60_000) + tzOffsetMin) % 1440) + 1440) % 1440;
  const from = minutes(policy.from);
  const to = minutes(policy.to);
  return from <= to ? local >= from && local < to : local >= from || local < to;
}

/** Retire d'une mesure ce que la politique n'autorise pas, avant tout stockage. */
export function filterSample(sample, policy) {
  const { location, network, usage, tz, ...rest } = sample;
  const tracked = inSchedule(policy, sample.at, tz ?? 0);
  const out = { ...rest };
  if (location && policy.location && tracked) out.location = location;
  if (network && policy.network) {
    const { ssid, ...net } = network;
    out.network = ssid && policy.location && tracked ? { ...net, ssid } : net;
  }
  if (usage && policy.usage) out.usage = usage;
  return out;
}
