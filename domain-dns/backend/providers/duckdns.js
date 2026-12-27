// DuckDNS : IP et TXT seulement. Le jeton est dans l'URL (imposé par l'API) : jamais journalisée ni renvoyée.
import { DnsError } from '../errors.js';
import { parseNames } from '../records.js';

const SUFFIX = '.duckdns.org';
/** `home`, `home.duckdns.org` → `home.duckdns.org`. */
export const duckNames = (raw) => parseNames(String(raw ?? '').split(/[\s,;]+/).filter(Boolean).map((n) => (n.includes('.') ? n : `${n}${SUFFIX}`)).join(' '))
  .filter((n) => n.endsWith(SUFFIX) && n.slice(0, -SUFFIX.length).split('.').length === 1);

export default {
  id: 'duckdns', name: 'DuckDNS', fields: [], secrets: ['duckdnsToken'], dynamic: true, types: ['A', 'AAAA', 'TXT'], gapMs: 1000,
  create(cfg, { http }) {
    const names = duckNames(cfg.ddnsRecords);
    const call = async (name, params) => {
      const res = await http.send({
        url: 'https://www.duckdns.org/update', method: 'GET', responseType: 'text',
        query: { domains: name.slice(0, -SUFFIX.length), token: cfg.duckdnsToken.trim(), verbose: 'true', ...params },
      });
      const lines = String(res.body ?? '').split('\n').map((l) => l.trim());
      if (res.status !== 200 || lines[0] !== 'OK') throw new DnsError(lines[0] === 'KO' ? 'AUTH' : 'PROTOCOL');
      return lines.filter(Boolean).pop();
    };
    const zoneName = (name) => { if (!names.includes(name)) throw new DnsError('NOT_FOUND'); return name; };
    return {
      // L'API n'a aucune lecture : on valide la saisie seulement.
      test: async () => ({ zones: names, unverified: true }),
      listZones: async () => names.map((name) => ({ id: name, name, nameServers: [] })),
      async updateDynamic({ ipv4, ipv6 }) {
        if (names.length === 0) throw new DnsError('no_records');
        const out = [];
        for (const name of names) {
          try {
            const last = await call(name, { ...(ipv4 ? { ip: ipv4 } : {}), ...(ipv6 ? { ipv6 } : {}) });
            out.push({ name, status: last === 'NOCHANGE' ? 'unchanged' : 'updated' });
          } catch (e) { out.push({ name, status: 'failed', code: e.code, fatal: e.code === 'AUTH' }); }
        }
        return out;
      },
      async upsertRrset(zone, rr) {
        if (rr.type !== 'TXT' || rr.values.length !== 1) throw new DnsError('unsupported');
        await call(zoneName(zone.name), { txt: rr.values[0] });
      },
      async deleteRrset(zone, rr) {
        if (rr.type !== 'TXT') throw new DnsError('unsupported');
        await call(zoneName(zone.name), { txt: '', clear: 'true' });
      },
    };
  },
};
