// easyDNS REST (jeton = utilisateur HTTP Basic, clé = mot de passe). Formats repris de lego et easydns-mcp :
// la documentation officielle n'est pas lisible hors navigateur — à confirmer sur le bac à sable.
import { DnsError } from '../errors.js';
import { fqdn, group, noDot, parseMx, relative, syncValues } from '../records.js';

const WRITABLE = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'];
const toWire = (type, v) => (type === 'MX' ? { rdata: `${parseMx(v).host}.`, prio: parseMx(v).priority } : { rdata: ['CNAME', 'NS'].includes(type) ? `${v}.` : v, prio: 0 });
const fromWire = (type, r, zone) => {
  if (type === 'TXT') return String(r.rdata).replace(/^"(.*)"$/s, '$1');
  if (!['CNAME', 'NS', 'MX', 'PTR'].includes(type)) return String(r.rdata);
  const raw = String(r.rdata);
  const host = raw === '@' ? zone : raw.endsWith('.') ? noDot(raw) : fqdn(raw, zone);
  return type === 'MX' ? `${Number(r.prio) || 0} ${host}` : host;
};

export default {
  id: 'easydns', name: 'easyDNS', fields: ['easydnsUser'], secrets: ['easydnsToken', 'easydnsKey'], types: WRITABLE, gapMs: 500,
  create(cfg, { http }) {
    const base = cfg.easydnsSandbox === true ? 'https://sandbox.rest.easydns.net/' : 'https://rest.easydns.net/';
    const auth = { type: 'basic', username: cfg.easydnsToken.trim(), password: cfg.easydnsKey.trim() };
    const call = async (method, path, json) => {
      const { body } = await http.ok({ baseUrl: base, path, method, query: { format: 'json' }, json, auth });
      if (!body || typeof body !== 'object') throw new DnsError('PROTOCOL');
      if (body.error) throw new DnsError('invalid_request');
      return body;
    };
    const listZones = async () => {
      const data = (await call('GET', `domains/list/${encodeURIComponent(cfg.easydnsUser.trim())}`)).data;
      const index = data?.index ?? data ?? {};
      const names = (Array.isArray(index) ? index : Object.entries(index).map(([k, v]) => (typeof v === 'string' ? v : v?.domain ?? v?.name ?? k)))
        .map((x) => (typeof x === 'string' ? x : x?.domain ?? x?.name)).filter((x) => typeof x === 'string' && /^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(x));
      return [...new Set(names.map((n) => n.toLowerCase()))].map((name) => ({ id: name, name, nameServers: [] }));
    };
    const rows = async (zone) => {
      const data = (await call('GET', `zones/records/all/${encodeURIComponent(zone.name)}`)).data;
      return (Array.isArray(data) ? data : []).filter((r) => [...WRITABLE, 'SRV', 'CAA', 'PTR'].includes(String(r.type).toUpperCase())).map((r) => {
        const type = String(r.type).toUpperCase();
        return { id: String(r.id), name: fqdn(r.host, zone.name), type, ttl: Number(r.ttl) || 0, value: fromWire(type, r, zone.name), readOnly: !WRITABLE.includes(type) };
      });
    };
    const body = (zone, rr, v) => ({ domain: zone.name, host: relative(rr.name, zone.name), type: rr.type, ttl: Math.max(rr.ttl, 300), geozone_id: 0, ...toWire(rr.type, v) });
    const remove = (zone, r) => call('DELETE', `zones/records/${encodeURIComponent(zone.name)}/${encodeURIComponent(r.id)}`);
    const exact = async (zone, rr) => (await rows(zone)).filter((r) => r.name === rr.name && r.type === rr.type);
    return {
      test: async () => ({ zones: (await listZones()).map((z) => z.name) }),
      listZones,
      listRrsets: async (zone) => group(await rows(zone)),
      async upsertRrset(zone, rr) {
        if (!WRITABLE.includes(rr.type)) throw new DnsError('unsupported');
        await syncValues(await exact(zone, rr), rr.values, {
          create: (v) => call('PUT', `zones/records/add/${encodeURIComponent(zone.name)}/${rr.type}`, body(zone, rr, v)),
          update: (r, v) => call('POST', `zones/records/${encodeURIComponent(r.id)}`, body(zone, rr, v)),
          remove: (r) => remove(zone, r),
        }, (r) => r.ttl !== Math.max(rr.ttl, 300));
      },
      async deleteRrset(zone, rr) {
        if (!WRITABLE.includes(rr.type)) throw new DnsError('unsupported');
        for (const r of await exact(zone, rr)) await remove(zone, r);
      },
    };
  },
};
