// DNS Made Easy V2.0 : en-têtes x-dnsme-* (HMAC-SHA1 de la date). Lecture/création/suppression d'après lego ;
// pagination, liste des domaines et PUT d'après la doc V2.0 (non relisible hors navigateur) : à confirmer sur un compte réel.
import { DnsError } from '../errors.js';
import { fqdn, group, noDot, parseMx, parseSrv, relative, syncValues } from '../records.js';
import { hmacSha1Hex } from '../sign.js';

const BASE = 'https://api.dnsmadeeasy.com/V2.0/';
const WRITABLE = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'NS', 'PTR'];
const target = (v, zone) => (String(v).endsWith('.') ? noDot(v) : v === '' || v === '@' ? zone : `${v}.${zone}`).toLowerCase();

function fromRecord(r, zone) {
  const type = r.type;
  if (type === 'MX') return `${r.mxLevel ?? 0} ${target(r.value, zone)}`;
  if (type === 'SRV') return `${r.priority ?? 0} ${r.weight ?? 0} ${r.port ?? 0} ${target(r.value, zone)}`;
  if (type === 'TXT') return String(r.value).replace(/^"(.*)"$/s, '$1');
  return ['CNAME', 'NS', 'PTR'].includes(type) ? target(r.value, zone) : String(r.value);
}
function toRecord(rr, v, zone) {
  const out = { name: relative(rr.name, zone, ''), type: rr.type, ttl: Math.max(rr.ttl, 30), gtdLocation: 'DEFAULT' };
  if (rr.type === 'MX') { const m = parseMx(v); return { ...out, mxLevel: m.priority, value: `${m.host}.` }; }
  if (rr.type === 'SRV') { const s = parseSrv(v); return { ...out, priority: s.priority, weight: s.weight, port: s.port, value: `${noDot(s.target)}.` }; }
  return { ...out, value: ['CNAME', 'NS', 'PTR'].includes(rr.type) ? `${v}.` : rr.type === 'TXT' ? `"${v.replace(/"/g, '\\"')}"` : v };
}

export default {
  id: 'dnsmadeeasy', name: 'DNS Made Easy', fields: ['dnsmeApiKey'], secrets: ['dnsmeSecretKey'], types: WRITABLE, gapMs: 250,
  create(cfg, { http }) {
    const apiKey = cfg.dnsmeApiKey.trim();
    const secret = cfg.dnsmeSecretKey.trim();
    const request = (method, path, { query, json, responseType } = {}) => {
      const date = new Date().toUTCString();
      return http.ok({ baseUrl: BASE, path, method, query, json, responseType, headers: { 'x-dnsme-apikey': apiKey, 'x-dnsme-requestdate': date, 'x-dnsme-hmac': hmacSha1Hex(secret, date) } });
    };
    const paged = async (path) => {
      const out = [];
      for (let page = 1; page <= 30; page++) {
        const { body } = await request('GET', path, { query: page > 1 ? { page } : undefined });
        if (!body || !Array.isArray(body.data)) throw new DnsError('PROTOCOL');
        out.push(...body.data);
        if (page >= (body.totalPages ?? 1)) break;
      }
      return out;
    };
    const listZones = async () => (await paged('dns/managed')).map((d) => ({ id: String(d.id), name: String(d.name).toLowerCase(), nameServers: (d.nameServers ?? []).map((n) => noDot(n.fqdn ?? n)) }));
    const root = (zone) => { if (!/^\d{1,20}$/.test(zone.id)) throw new DnsError('invalid_zone'); return `dns/managed/${zone.id}/records`; };
    const rows = async (zone) => (await paged(root(zone))).filter((r) => [...WRITABLE, 'CAA'].includes(r.type)).map((r) => ({
      id: String(r.id), name: fqdn(r.name, zone.name), type: r.type, ttl: r.ttl, value: fromRecord(r, zone.name), readOnly: !WRITABLE.includes(r.type),
    }));
    const exact = async (zone, rr) => (await rows(zone)).filter((r) => r.name === rr.name && r.type === rr.type);
    const remove = (zone, r) => request('DELETE', `${root(zone)}/${encodeURIComponent(r.id)}`, { responseType: 'text' });
    return {
      test: async () => ({ zones: (await listZones()).map((z) => z.name) }),
      listZones,
      listRrsets: async (zone) => group(await rows(zone)),
      async upsertRrset(zone, rr) {
        if (!WRITABLE.includes(rr.type)) throw new DnsError('unsupported');
        await syncValues(await exact(zone, rr), rr.values, {
          create: (v) => request('POST', root(zone), { json: toRecord(rr, v, zone.name) }),
          update: (r, v) => request('PUT', `${root(zone)}/${encodeURIComponent(r.id)}`, { json: { id: Number(r.id), ...toRecord(rr, v, zone.name) }, responseType: 'text' }),
          remove: (r) => remove(zone, r),
        }, (r) => r.ttl !== Math.max(rr.ttl, 30));
      },
      async deleteRrset(zone, rr) {
        if (!WRITABLE.includes(rr.type)) throw new DnsError('unsupported');
        for (const r of await exact(zone, rr)) await remove(zone, r);
      },
    };
  },
};
