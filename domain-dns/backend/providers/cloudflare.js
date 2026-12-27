import { DnsError, statusCode } from '../errors.js';
import { group, noDot, parseCaa, parseMx, parseSrv, syncValues, TYPES } from '../records.js';

const BASE = 'https://api.cloudflare.com/client/v4/';
const PROXIABLE = new Set(['A', 'AAAA', 'CNAME']);

/** Enregistrement Cloudflare → valeur au format commun. */
function toValue(r) {
  if (r.type === 'MX') return `${r.priority ?? 0} ${noDot(r.content)}`;
  if (r.type === 'SRV' && r.data) return `${r.data.priority ?? r.priority ?? 0} ${r.data.weight ?? 0} ${r.data.port ?? 0} ${noDot(r.data.target ?? '') || '.'}`;
  if (r.type === 'CAA' && r.data) return `${r.data.flags ?? 0} ${r.data.tag} "${r.data.value}"`;
  if (r.type === 'TXT') return String(r.content).replace(/^"(.*)"$/s, '$1').replace(/"\s+"/g, '');
  return ['CNAME', 'NS', 'PTR'].includes(r.type) ? noDot(r.content) : String(r.content);
}

function toBody(rr, v) {
  const proxied = PROXIABLE.has(rr.type) && rr.proxied === true;
  const base = { type: rr.type, name: rr.name, ttl: proxied ? 1 : rr.ttl };
  if (PROXIABLE.has(rr.type)) base.proxied = proxied;
  if (rr.type === 'MX') { const m = parseMx(v); return { ...base, priority: m.priority, content: m.host }; }
  if (rr.type === 'SRV') return { ...base, data: parseSrv(v) };
  if (rr.type === 'CAA') return { ...base, data: parseCaa(v) };
  return { ...base, content: v };
}

export default {
  id: 'cloudflare', name: 'Cloudflare', fields: [], secrets: ['cloudflareToken'], proxied: true, gapMs: 120,
  create(cfg, { http }) {
    const call = async (method, path, { query, json } = {}) => {
      const res = await http.send({ baseUrl: BASE, path, method, query, json, auth: { type: 'bearer', token: cfg.cloudflareToken.trim() } });
      if (res.status >= 400 || res.body?.success === false) throw new DnsError(statusCode(res.status), res.status);
      if (!res.body || typeof res.body !== 'object') throw new DnsError('PROTOCOL');
      return res.body;
    };
    const paged = async (path, query = {}) => {
      const out = [];
      for (let page = 1; page <= 50; page++) {
        const b = await call('GET', path, { query: { ...query, page, per_page: 100 } });
        out.push(...(b.result ?? []));
        if (!b.result?.length || page >= (b.result_info?.total_pages ?? 1)) break;
      }
      return out;
    };
    const rows = async (zone, query) => (await paged(`zones/${zone.id}/dns_records`, query)).filter((r) => TYPES.includes(r.type))
      .map((r) => ({ id: r.id, name: noDot(r.name).toLowerCase(), type: r.type, ttl: r.ttl, value: toValue(r), proxied: PROXIABLE.has(r.type) ? r.proxied === true : undefined }));
    const exact = (zone, rr) => rows(zone, { type: rr.type, name: rr.name });
    return {
      test: async () => ({ zones: (await paged('zones')).map((z) => z.name) }),
      listZones: async () => (await paged('zones')).map((z) => ({ id: z.id, name: z.name, nameServers: z.name_servers ?? [] })),
      listRrsets: async (zone) => group(await rows(zone)),
      async upsertRrset(zone, rr) {
        const path = `zones/${zone.id}/dns_records`;
        await syncValues(await exact(zone, rr), rr.values, {
          create: (v) => call('POST', path, { json: toBody(rr, v) }),
          update: (r, v) => call('PATCH', `${path}/${r.id}`, { json: toBody({ ...rr, proxied: rr.proxied ?? r.proxied }, v) }),
          remove: (r) => call('DELETE', `${path}/${r.id}`),
        }, (r) => r.ttl !== rr.ttl || (rr.proxied !== undefined && r.proxied !== rr.proxied));
      },
      async deleteRrset(zone, rr) {
        for (const r of await exact(zone, rr)) await call('DELETE', `zones/${zone.id}/dns_records/${r.id}`);
      },
    };
  },
};
