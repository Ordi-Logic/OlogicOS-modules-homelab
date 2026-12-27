// GoDaddy : jeton personnel (PAT). Domaines et écritures par type+nom : API v1 ; liste des enregistrements : API v3
// (la v1 n'a pas de « tout lister »). Spécifications publiques developer.godaddy.com/openapi.
import { DnsError } from '../errors.js';
import { fqdn, noDot, parseMx, relative } from '../records.js';

const BASE = 'https://api.godaddy.com/';
const WRITABLE = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'];
const fromRow = (r) => (r.type === 'MX' ? `${r.priority ?? 0} ${noDot(r.data)}` : r.type === 'TXT' ? String(r.data) : noDot(r.data));

export default {
  id: 'godaddy', name: 'GoDaddy', fields: [], secrets: ['godaddyToken'], types: WRITABLE, gapMs: 1100,
  create(cfg, { http }) {
    const auth = { type: 'bearer', token: cfg.godaddyToken.trim() };
    const call = async (method, path, { query, json } = {}) => (await http.ok({ baseUrl: BASE, path, method, query, json, auth })).body;
    let cache;
    const domains = async () => {
      if (cache) return cache;
      const out = [];
      let marker;
      for (let i = 0; i < 10; i++) {
        const page = await call('GET', 'v1/domains', { query: { limit: 500, includes: 'nameServers', statuses: 'ACTIVE', marker } });
        if (!Array.isArray(page)) throw new DnsError('PROTOCOL');
        out.push(...page);
        if (page.length < 500) break;
        marker = page[page.length - 1].domain;
      }
      cache = out;
      return out;
    };
    const listZones = async () => (await domains()).map((d) => ({ id: d.domain.toLowerCase(), name: d.domain.toLowerCase(), nameServers: d.nameServers ?? [] }));
    const path = (zone, rr) => `v1/domains/${encodeURIComponent(zone.name)}/records/${rr.type}/${encodeURIComponent(relative(rr.name, zone.name))}`;
    return {
      test: async () => ({ zones: (await listZones()).map((z) => z.name) }),
      listZones,
      async listRrsets(zone) {
        const rows = [];
        for (let page = 1; page <= 30; page++) {
          const b = await call('GET', `v3/domains/zones/${encodeURIComponent(zone.name)}/dns-records`, { query: { page, pageSize: 100 } });
          const items = b?.items ?? [];
          rows.push(...items);
          if (items.length < 100) break;
        }
        const sets = new Map();
        for (const r of rows) {
          if (![...WRITABLE, 'SRV', 'CAA'].includes(r.type)) continue;
          const name = fqdn(r.name, zone.name);
          const k = `${name}|${r.type}`;
          if (!sets.has(k)) sets.set(k, { name, type: r.type, ttl: r.ttl, values: [], ...(WRITABLE.includes(r.type) ? {} : { readOnly: true }) });
          sets.get(k).values.push(fromRow(r));
        }
        return [...sets.values()];
      },
      async upsertRrset(zone, rr) {
        if (!WRITABLE.includes(rr.type)) throw new DnsError('unsupported');
        const json = rr.values.map((v) => {
          const ttl = Math.max(rr.ttl, 600);
          if (rr.type !== 'MX') return { data: v, ttl };
          const m = parseMx(v);
          return { data: m.host, priority: m.priority, ttl };
        });
        await http.ok({ baseUrl: BASE, path: path(zone, rr), method: 'PUT', json, auth, responseType: 'text' });
      },
      async deleteRrset(zone, rr) {
        if (!WRITABLE.includes(rr.type)) throw new DnsError('unsupported');
        await http.ok({ baseUrl: BASE, path: path(zone, rr), method: 'DELETE', auth, responseType: 'text' });
      },
      async domainInfo(name) {
        const d = (await domains()).find((x) => x.domain.toLowerCase() === name);
        return d ? { expires: d.expires ?? null, nameServers: d.nameServers ?? [], autoRenew: d.renewAuto === true, source: 'provider' } : null;
      },
    };
  },
};
