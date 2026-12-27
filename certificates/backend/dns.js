// Enregistrement TXT `_acme-challenge` par les outils MCP des modules DNS (aucun import entre modules).
import { CertError } from './errors.js';

/** `waitMs` : attente maximale de la propagation avant de demander la validation (modifiable en test). */
export const timings = { waitMs: 120_000, intervalMs: 5000, settleMs: 5000 };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export const DNS_MODULES = ['domain-dns', 'cloudflare'];

function caller(ctx, ref, principal) {
  if (!ctx.mcp) throw new CertError('DNS_UNAVAILABLE', 503);
  return async (tool, args = {}) => {
    const r = await ctx.mcp.callTool(tool, { instanceId: ref.instanceId, ...args }, principal);
    if (!r?.found) throw new CertError('DNS_UNAVAILABLE', 503);
    if (r.isError) throw new CertError('DNS_ERROR', 502);
    return typeof r.value === 'string' ? JSON.parse(r.value) : r.value;
  };
}

/** Zone la plus longue qui contient `fqdn`. */
function zoneFor(zones, fqdn) {
  const zone = zones.map((z) => String(z.name).toLowerCase()).filter((z) => fqdn === z || fqdn.endsWith(`.${z}`)).sort((a, b) => b.length - a.length)[0];
  if (!zone) throw new CertError('DNS_ZONE_NOT_FOUND');
  return zone;
}

const PROVIDERS = {
  /** Domaines & DNS raisonne en ensembles : une valeur s'ajoute à l'ensemble existant et s'en retire ensuite. */
  async 'domain-dns'(call, fqdn, value) {
    const zone = zoneFor((await call('domain_dns_list_zones')).zones, fqdn);
    const found = await call('domain_dns_list_records', { zone, type: 'TXT', name: fqdn, limit: 100 });
    const old = found.records.find((r) => r.name === fqdn && r.type === 'TXT')?.values ?? null;
    const record = { zone, type: 'TXT', name: fqdn };
    if (old) await call('domain_dns_update_record', { ...record, values: [...new Set([...old, value])] });
    else await call('domain_dns_create_record', { ...record, values: [value], ttl: 600 });
    return () => (old ? call('domain_dns_update_record', { ...record, values: old }) : call('domain_dns_delete_record', record));
  },
  async cloudflare(call, fqdn, value) {
    const zone = zoneFor((await call('cloudflare_list_zones')).zones, fqdn);
    const { record } = await call('cloudflare_create_dns_record', { zone, type: 'TXT', name: fqdn, content: value, ttl: 60 });
    return () => call('cloudflare_delete_dns_record', { zone, recordId: record.id });
  },
};

/** Attend que le TXT soit visible (DNS-over-HTTPS). Au-delà du délai, l'autorité de certification tranche. */
async function propagated(ctx, fqdn, value, signal) {
  const end = Date.now() + timings.waitMs;
  while (Date.now() < end && !signal?.aborted) {
    try {
      const r = await ctx.connectors.rest.request({ url: 'https://cloudflare-dns.com/dns-query', query: { name: fqdn, type: 'TXT' }, headers: { accept: 'application/dns-json' }, responseType: 'text', timeoutMs: 8000 });
      const answers = JSON.parse(r.body).Answer ?? [];
      if (answers.some((a) => String(a.data).replace(/"/g, '') === value)) break;
    } catch { /* résolveur injoignable : nouvel essai */ }
    await sleep(timings.intervalMs);
  }
  if (timings.settleMs) await sleep(timings.settleMs);
}

/** Pose le TXT du défi pour `domain` ; retourne la fonction de nettoyage. */
export async function presentTxt(ctx, ref, principal, domain, value, signal) {
  const provider = PROVIDERS[ref?.moduleId];
  if (!provider) throw new CertError('DNS_UNAVAILABLE', 503);
  const fqdn = `_acme-challenge.${domain}`;
  const cleanup = await provider(caller(ctx, ref, principal), fqdn, value);
  await propagated(ctx, fqdn, value, signal);
  return async () => {
    try { await cleanup(); } catch (e) { ctx.logger?.warn?.({ code: e.code }, 'certificates: TXT de défi non supprimé'); }
  };
}
