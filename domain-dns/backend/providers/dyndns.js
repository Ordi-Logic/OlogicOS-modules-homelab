// DynDNS (Remote Access API) : mise à jour d'IP seulement. help.dyn.com/remote-access-api/perform-update
import { DnsError, statusCode } from '../errors.js';
import { parseNames } from '../records.js';

export const USER_AGENT = 'OrdiLogic - OlogicOS domain-dns - 1.0';
/** Codes « arrêter jusqu'à correction par l'utilisateur ». `911`/`dnserr` : réessayer plus tard. */
export const FATAL = ['badauth', '!donator', 'badagent', 'notfqdn', 'nohost', 'numhost', 'abuse'];

export default {
  id: 'dyndns', name: 'DynDNS', fields: ['dyndnsUser'], secrets: ['dyndnsKey'], dynamic: true, write: false, types: ['A', 'AAAA'], gapMs: 2000,
  create(cfg, { http }) {
    const names = parseNames(cfg.ddnsRecords);
    return {
      // Aucun appel de lecture dans cette API : un « test » provoquerait une mise à jour. On valide la saisie seulement.
      test: async () => ({ zones: names, unverified: true }),
      listZones: async () => names.map((name) => ({ id: name, name, nameServers: [] })),
      async updateDynamic({ ipv4, ipv6 }) {
        if (names.length === 0) throw new DnsError('no_records');
        const res = await http.send({
          url: 'https://members.dyndns.org/v3/update', method: 'GET', responseType: 'text', headers: { 'user-agent': USER_AGENT },
          query: { hostname: names.join(','), myip: [ipv4, ipv6].filter(Boolean).join(',') },
          auth: { type: 'basic', username: cfg.dyndnsUser.trim(), password: cfg.dyndnsKey.trim() },
        });
        const lines = String(res.body ?? '').trim().split('\n').map((l) => l.trim().split(/\s+/)[0]).filter(Boolean);
        const known = (c) => c === 'good' || c === 'nochg' || c === 'dnserr' || c === '911' || FATAL.includes(c);
        if (!lines.length || !lines.every(known)) throw new DnsError(statusCode(res.status), res.status);
        // Un code de compte (badauth…) n'est rendu qu'une fois : il s'applique à tous les noms.
        return names.map((name, i) => {
          const code = lines[i] ?? lines[0];
          return { name, status: code === 'good' ? 'updated' : code === 'nochg' ? 'unchanged' : 'failed', code, fatal: FATAL.includes(code) };
        });
      },
    };
  },
};
