import net from 'node:net';

/** Journal du pare-feu OPNsense/pfSense (`filterlog`) : CSV positionnel. Retourne `null` si la ligne n'a pas ce format. */
const ACTIONS = ['pass', 'block', 'reject', 'rdr', 'nat', 'binat', 'scrub'];
const word = (v, n = 32) => (/^[A-Za-z0-9_.:-]+$/.test(v ?? '') ? v.slice(0, n) : null);
const port = (v) => (/^\d{1,5}$/.test(v ?? '') && +v <= 65535 ? +v : null);

export function parseFilterlog(message) {
  const f = String(message ?? '').split(',');
  const [, , , rule, iface, reason, action, dir, ipv] = f;
  if (f.length < 17 || !ACTIONS.includes(action) || !['in', 'out'].includes(dir) || !['4', '6'].includes(ipv)) return null;
  const v4 = ipv === '4';
  const proto = String((v4 ? f[16] : f[12]) ?? '').toLowerCase();
  const src = v4 ? f[18] : f[15];
  const dst = v4 ? f[19] : f[16];
  if (!net.isIP(src) || !net.isIP(dst)) return null;
  const hasPorts = proto === 'tcp' || proto === 'udp';
  return {
    action, dir, ipv: +ipv, iface: word(iface), reason: word(reason), rule: word(rule, 64), proto: word(proto, 16),
    src, dst, sport: hasPorts ? port(v4 ? f[20] : f[17]) : null, dport: hasPorts ? port(v4 ? f[21] : f[18]) : null,
  };
}
