// Registre des fournisseurs. Un adaptateur : create(cfg, { http, state }) → { test(), listZones(), listRrsets(zone),
// upsertRrset(zone, rr, existing), deleteRrset(zone, existing), domainInfo?(name), updateDynamic?(…) }.
// `capabilities` pilote l'interface et les outils MCP.
import cloudflare from './cloudflare.js';
import route53 from './route53.js';
import azure from './azure.js';
import google from './google.js';
import godaddy from './godaddy.js';
import easydns from './easydns.js';
import dnsmadeeasy from './dnsmadeeasy.js';
import dyndns from './dyndns.js';
import duckdns from './duckdns.js';
import { DnsError } from '../errors.js';
import { createHttp } from '../http.js';
import { TYPES } from '../records.js';

export const PROVIDERS = Object.fromEntries([route53, azure, google, godaddy, easydns, dnsmadeeasy, cloudflare, dyndns, duckdns].map((p) => [p.id, p]));
export const MASK = '********';

export const describe = (id) => {
  const p = PROVIDERS[id];
  if (!p) return null;
  return { id, name: p.name, dynamic: p.dynamic === true, write: p.write !== false, types: p.types ?? TYPES, proxied: p.proxied === true, fields: p.fields, secrets: p.secrets };
};

/** Vérifie la présence des identifiants puis construit l'adaptateur. */
export function createAdapter(cfg, ctx, { key = 'default', timeoutMs, signal, state } = {}) {
  const p = PROVIDERS[cfg?.provider];
  if (!p) throw new DnsError('invalid_provider');
  for (const f of [...p.fields, ...p.secrets]) {
    const v = typeof cfg[f] === 'string' ? cfg[f].trim() : '';
    if (!v || v === MASK || v.length > 16_384) throw new DnsError('AUTH');
    if (f !== 'googleServiceAccount' && /[\s\u0000-\u001F]/.test(v)) throw new DnsError('AUTH');
  }
  const http = createHttp(ctx, { key, gapMs: p.gapMs, timeoutMs, signal });
  const adapter = p.create(cfg, { http, ctx, key, state });
  return { ...adapter, provider: describe(p.id) };
}
