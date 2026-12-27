import { createPrivateKey } from 'node:crypto';
import { DnsError } from '../errors.js';
import { dot, noDot, TYPES } from '../records.js';
import { digest, jwtRS256 } from '../sign.js';
import { unquoteTxt } from './route53.js';

const BASE = 'https://dns.googleapis.com/dns/v1/';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/ndev.clouddns.readwrite';
const quote = (v) => (v.match(/[\s\S]{1,255}/g) ?? ['']).map((c) => `"${c.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(' ');
const toWire = (type, v) => (type === 'TXT' ? quote(v) : ['CNAME', 'NS', 'PTR', 'MX', 'SRV'].includes(type) ? dot(v) : v);
const fromWire = (type, v) => (type === 'TXT' ? unquoteTxt(v) : ['CNAME', 'NS', 'PTR', 'MX', 'SRV'].includes(type) ? noDot(v) : v);

/** JSON du compte de service. `token_uri` du fichier est ignoré (hôte fixe). */
export function parseServiceAccount(raw) {
  try {
    const j = JSON.parse(raw);
    if (!/^[^\s@]+@[^\s@]+$/.test(j.client_email) || !/^[a-z0-9.:-]{4,100}$/.test(j.project_id)) throw new Error('shape');
    return { email: j.client_email, project: j.project_id, key: createPrivateKey(j.private_key) };
  } catch { throw new DnsError('invalid_service_account'); }
}

export default {
  id: 'google', name: 'Google Cloud DNS', fields: [], secrets: ['googleServiceAccount'], gapMs: 120,
  create(cfg, { http }) {
    const sa = parseServiceAccount(cfg.googleServiceAccount);
    const auth = {
      type: 'token',
      provider: {
        key: `domain-dns:google:${digest(cfg.googleServiceAccount)}`,
        fetch: async () => {
          const iat = Math.floor(Date.now() / 1000);
          const assertion = jwtRS256({ iss: sa.email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 }, sa.key);
          const res = await http.connectors.rest.request({
            url: TOKEN_URL, method: 'POST', timeoutMs: 10_000, headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
          });
          if (res.status !== 200 || !res.body?.access_token) throw new DnsError('AUTH');
          return { token: res.body.access_token, expiresInMs: Math.max((Number(res.body.expires_in) || 3600) - 60, 60) * 1000 };
        },
      },
    };
    const call = async (method, path, { query, json } = {}) => (await http.ok({ baseUrl: BASE, path, method, query, json, auth })).body;
    const paged = async (path, key) => {
      const out = [];
      let pageToken;
      for (let i = 0; i < 30; i++) {
        const b = await call('GET', path, { query: { pageToken } });
        out.push(...(b?.[key] ?? []));
        pageToken = b?.nextPageToken;
        if (!pageToken) break;
      }
      return out;
    };
    const root = `projects/${encodeURIComponent(sa.project)}/managedZones`;
    const zonePath = (zone) => `${root}/${encodeURIComponent(zone.id)}`;
    const listZones = async () => (await paged(root, 'managedZones')).filter((z) => z.visibility !== 'private')
      .map((z) => ({ id: z.name, name: noDot(z.dnsName).toLowerCase(), nameServers: (z.nameServers ?? []).map(noDot) }));
    const raw = (zone) => paged(`${zonePath(zone)}/rrsets`, 'rrsets');
    const find = async (zone, rr) => (await raw(zone)).find((s) => noDot(s.name).toLowerCase() === rr.name && s.type === rr.type);
    const change = (zone, json) => call('POST', `${zonePath(zone)}/changes`, { json });
    return {
      test: async () => ({ zones: (await listZones()).map((z) => z.name) }),
      listZones,
      async listRrsets(zone) {
        return (await raw(zone)).filter((s) => TYPES.includes(s.type)).map((s) => ({
          name: noDot(s.name).toLowerCase(), type: s.type, ttl: s.ttl, values: (s.rrdatas ?? []).map((v) => fromWire(s.type, v)), ...(s.routingPolicy ? { readOnly: true } : {}),
        }));
      },
      async upsertRrset(zone, rr) {
        const old = await find(zone, rr);
        await change(zone, { ...(old ? { deletions: [old] } : {}), additions: [{ name: dot(rr.name), type: rr.type, ttl: Math.max(rr.ttl, 30), rrdatas: rr.values.map((v) => toWire(rr.type, v)) }] });
      },
      async deleteRrset(zone, rr) {
        const old = await find(zone, rr);
        if (!old) throw new DnsError('NOT_FOUND');
        await change(zone, { deletions: [old] });
      },
    };
  },
};
