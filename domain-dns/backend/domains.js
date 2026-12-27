// Suivi des domaines : registraire (si l'API du fournisseur le permet) sinon RDAP public.
// Serveurs RDAP pris UNIQUEMENT dans la liste IANA, en HTTPS, sans redirection.
import { createHash } from 'node:crypto';
import { noDot, parseNames } from './records.js';

export const BOOTSTRAP = 'https://data.iana.org/rdap/dns.json';
const DAY = 86_400_000;
let boot = { at: 0, map: null };
const cache = new Map();
export const resetRdap = () => { boot = { at: 0, map: null }; cache.clear(); };

async function get(ctx, url) {
  const r = await ctx.connectors.rest.request({ url, method: 'GET', timeoutMs: 8000, maxBytes: 2 * 1024 * 1024, responseType: 'text' });
  return { status: r.status, body: r.status === 200 ? JSON.parse(String(r.body)) : null };
}

async function servers(ctx) {
  if (boot.map && Date.now() - boot.at < DAY) return boot.map;
  const { body } = await get(ctx, BOOTSTRAP);
  const map = new Map();
  for (const [tlds, urls] of body?.services ?? []) {
    const url = urls.find((u) => /^https:\/\/[a-z0-9.-]*[a-z][a-z0-9.-]*(:443)?\//i.test(u));
    if (url) for (const t of tlds) map.set(t.toLowerCase(), url);
  }
  if (map.size) boot = { at: Date.now(), map };
  return map;
}

export async function rdapLookup(ctx, domain) {
  const hit = cache.get(domain);
  if (hit && Date.now() - hit.at < (hit.value ? DAY : 3_600_000)) return hit.value;
  let value = null;
  try {
    const base = (await servers(ctx)).get(domain.split('.').pop());
    if (base) {
      const { body } = await get(ctx, `${base.endsWith('/') ? base : `${base}/`}domain/${encodeURIComponent(domain)}`);
      if (body) {
        const exp = body.events?.find((e) => e.eventAction === 'expiration')?.eventDate;
        value = {
          expires: exp && Number.isFinite(Date.parse(exp)) ? new Date(exp).toISOString() : null,
          nameServers: (body.nameservers ?? []).map((n) => noDot(n.ldhName ?? '').toLowerCase()).filter(Boolean).slice(0, 13), source: 'rdap',
        };
      }
    }
  } catch { /* RDAP indisponible : « inconnu » */ }
  if (cache.size > 500) cache.clear();
  cache.set(domain, { at: Date.now(), value });
  return value;
}

/** `exemple.com=2027-05-01, autre.ca=2027-01-31` → Map. */
export function parseManual(raw) {
  const out = new Map();
  for (const part of String(raw ?? '').split(/[,;\n]+/)) {
    const m = /^\s*([a-z0-9.-]+)\s*[=:]\s*(\d{4}-\d{2}-\d{2})\s*$/i.exec(part);
    if (m && Number.isFinite(Date.parse(m[2]))) out.set(noDot(m[1].toLowerCase()), new Date(m[2]).toISOString());
  }
  return out;
}

const trackable = (n) => !n.endsWith('.arpa') && !n.endsWith('.duckdns.org');
export const daysLeft = (iso, now = Date.now()) => (iso ? Math.floor((Date.parse(iso) - now) / DAY) : null);

/** Domaines suivis : zones du compte + liste manuelle (les noms DynDNS/DuckDNS ne sont pas des domaines enregistrés). */
export async function collectDomains(ctx, cfg, adapter, zones) {
  const manual = parseManual(cfg.manualExpiry);
  const own = adapter.provider.dynamic ? [] : zones.map((z) => z.name);
  const names = [...new Set([...own, ...parseNames(cfg.watchDomains, 50), ...manual.keys()])].filter(trackable).slice(0, 50);
  const out = [];
  for (const name of names) {
    let info = null;
    try { info = (await adapter.domainInfo?.(name)) ?? null; } catch { /* droits absents : repli RDAP */ }
    info ??= await rdapLookup(ctx, name);
    const expires = info?.expires ?? manual.get(name) ?? null;
    out.push({
      name, expires, daysLeft: daysLeft(expires), nameServers: (info?.nameServers ?? []).map((n) => noDot(n).toLowerCase()).sort(),
      autoRenew: info?.autoRenew ?? null, source: info?.expires ? info.source : expires ? 'manual' : 'unknown',
    });
  }
  return out;
}

export const nsKey = (list) => createHash('sha1').update(list.join(',')).digest('hex');
