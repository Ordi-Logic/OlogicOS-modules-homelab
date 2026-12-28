import net from 'node:net';

/** Configuration d'un serveur syslog : lecture tolérante de `instance.config` → objet validé. Aucune E/S. */

const bool = (v, d) => (v === undefined || v === null || v === '' ? d : v === true || v === 'true');
const int = (v, d, min, max) => { if (v === undefined || v === null || v === '') return d; const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : NaN; };

export const stripV6 = (ip) => String(ip ?? '').replace(/^::ffff:/i, '');

/** `IP` ou `IP/bits` → `{ test(ip) }` ; `null` si invalide. */
export function cidrMatcher(entry) {
  const [addr, bits, extra] = String(entry ?? '').trim().split('/');
  const fam = net.isIPv4(addr) ? 'ipv4' : net.isIPv6(addr) ? 'ipv6' : null;
  if (!fam || extra !== undefined || (bits !== undefined && (!/^\d{1,3}$/.test(bits) || Number(bits) > (fam === 'ipv4' ? 32 : 128)))) return null;
  const list = new net.BlockList();
  if (bits === undefined) list.addAddress(addr, fam); else list.addSubnet(addr, Number(bits), fam);
  return { test: (ip) => { const v = stripV6(ip); const f = net.isIPv4(v) ? 'ipv4' : net.isIPv6(v) ? 'ipv6' : null; return !!f && list.check(v, f); } };
}

/** Sources autorisées : une par ligne (ou séparées par des virgules), `IP[/bits] [nom]`. */
export function parseSources(text) {
  const sources = []; let invalid = false;
  for (const line of String(text ?? '').split(/[\n,;]/)) {
    const v = line.trim();
    if (!v || v.startsWith('#')) continue;
    const [cidr, ...rest] = v.split(/\s+/);
    const m = cidrMatcher(cidr);
    if (!m) { invalid = true; continue; }
    sources.push({ cidr, name: rest.join(' ').slice(0, 64), test: m.test });
  }
  return { sources: sources.slice(0, 500), invalid };
}

export const TRANSPORTS = ['udp', 'tcp', 'tls'];
const DEFAULT_PORT = { udp: 514, tcp: 514, tls: 6514 };

/** @returns {{ cfg: object, errors: string[] }} `errors` = codes génériques. */
export function readConfig(config = {}) {
  const errors = [];
  const transports = {};
  for (const t of TRANSPORTS) {
    const port = int(config[`${t}Port`], DEFAULT_PORT[t], 1, 65535);
    transports[t] = { enabled: bool(config[`${t}Enabled`], t !== 'tls'), port };
    if (transports[t].enabled && !Number.isInteger(port)) errors.push('PORT');
  }
  if (!TRANSPORTS.some((t) => transports[t].enabled)) errors.push('NO_TRANSPORT');
  if (transports.tcp.enabled && transports.tls.enabled && transports.tcp.port === transports.tls.port) errors.push('PORT_TAKEN');
  const certificate = config.certificatePem && config.privateKeyPem ? { certificatePem: config.certificatePem, privateKeyPem: config.privateKeyPem, passphrase: config.passphrase || undefined } : null;
  if (transports.tls.enabled && !certificate) errors.push('CERT_MISSING');
  const bindAddress = String(config.bindAddress ?? '').trim() || '0.0.0.0';
  if (!net.isIP(bindAddress)) errors.push('BIND_ADDRESS');
  const retentionDays = int(config.retentionDays, 30, 1, 3650);
  if (!Number.isInteger(retentionDays)) errors.push('RETENTION');
  const maxMessages = int(config.maxMessages, 5_000_000, 1000, 1_000_000_000);
  if (!Number.isInteger(maxMessages)) errors.push('MAX_MESSAGES');
  const { sources, invalid } = parseSources(config.sources);
  if (invalid) errors.push('SOURCES');
  return { cfg: { transports, certificate, bindAddress, retentionDays, maxMessages, sources }, errors: [...new Set(errors)] };
}
