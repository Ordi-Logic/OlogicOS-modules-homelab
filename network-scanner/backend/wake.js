// Wake-on-LAN : adresse MAC de l'inventaire (conservée quand l'hôte est hors ligne) ou saisie, paquet émis par le
// connecteur `wol`. Aucune socket ici.
import * as S from './state.js';
import * as V from './validate.js';
import { ipToInt, intToIp } from './ranges.js';

const fail = (code) => Object.assign(new Error(code), { code });
const MAC = /^([0-9a-f]{2})([:-])(?:[0-9a-f]{2}\2){4}[0-9a-f]{2}$/i;
const lastAddress = (n, len) => intToIp(n - (n % (2 ** (32 - len))) + 2 ** (32 - len) - 1);

/**
 * Adresses de diffusion : la diffusion locale, le /24 de l'hôte, et celle des réseaux CIDR des plages de l'instance
 * qui le contiennent (tous, sans hôte connu).
 */
export function broadcastsFor(ipRanges, ip) {
  const out = new Set(['255.255.255.255']);
  const target = ip ? ipToInt(ip) : null;
  if (target !== null) out.add(lastAddress(target, 24));
  for (const m of String(ipRanges ?? '').matchAll(/(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})/g)) {
    const net = ipToInt(m[1]); const len = Number(m[2]);
    if (net === null || len < 16 || len > 30) continue;
    const size = 2 ** (32 - len);
    if (target === null || Math.floor(target / size) === Math.floor(net / size)) out.add(lastAddress(net, len));
  }
  return [...out];
}

/** wake(ctx, instance, { ip?, mac? }) — exactement l'un des deux. */
export async function wakeHost(ctx, instance, { ip, mac } = {}) {
  if ((ip === undefined) === (mac === undefined)) throw fail('invalid_input');
  let address = mac;
  if (ip !== undefined) {
    const host = await S.loadHost(ctx, instance.id, V.ip(ip));
    if (!host) throw fail('not_found');
    if (!host.macAddress) throw fail('mac_unknown');
    address = host.macAddress;
  }
  if (typeof address !== 'string' || !MAC.test(address)) throw fail('invalid_input');
  try {
    await ctx.connectors.wol.wake(address, { broadcasts: broadcastsFor(instance.config?.ipRanges, ip) });
  } catch (e) {
    throw fail(e?.code === 'INVALID_TARGET' ? 'invalid_input' : 'wake_failed');
  }
  return { instanceId: instance.id, ...(ip ? { ip } : {}), mac: address.toLowerCase(), sent: true };
}
