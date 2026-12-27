import { DnsError } from '../errors.js';
import { noDot, parseCaa, parseMx, parseSrv, fqdn, relative, TYPES } from '../records.js';
import { digest } from '../sign.js';

const MGMT = 'https://management.azure.com';
const VERSION = '2018-05-01';
const GUID = /^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/;
const ZONE_ID = /^\/subscriptions\/[0-9a-fA-F-]{36}\/resourceGroups\/[^/?#%\\]+\/providers\/Microsoft\.Network\/dnszones\/[A-Za-z0-9_.-]+$/i;

function values(type, p) {
  if (type === 'A') return (p.ARecords ?? []).map((r) => r.ipv4Address);
  if (type === 'AAAA') return (p.AAAARecords ?? []).map((r) => r.ipv6Address);
  if (type === 'CNAME') return p.CNAMERecord ? [noDot(p.CNAMERecord.cname)] : [];
  if (type === 'MX') return (p.MXRecords ?? []).map((r) => `${r.preference} ${noDot(r.exchange)}`);
  if (type === 'TXT') return (p.TXTRecords ?? []).map((r) => (r.value ?? []).join(''));
  if (type === 'SRV') return (p.SRVRecords ?? []).map((r) => `${r.priority} ${r.weight} ${r.port} ${noDot(r.target)}`);
  if (type === 'CAA') return (p.caaRecords ?? []).map((r) => `${r.flags} ${r.tag} "${r.value}"`);
  if (type === 'NS') return (p.NSRecords ?? []).map((r) => noDot(r.nsdname));
  return (p.PTRRecords ?? []).map((r) => noDot(r.ptrdname));
}

function properties(rr) {
  const v = rr.values;
  const body = {
    A: () => ({ ARecords: v.map((ipv4Address) => ({ ipv4Address })) }),
    AAAA: () => ({ AAAARecords: v.map((ipv6Address) => ({ ipv6Address })) }),
    CNAME: () => ({ CNAMERecord: { cname: v[0] } }),
    MX: () => ({ MXRecords: v.map(parseMx).map((m) => ({ preference: m.priority, exchange: m.host })) }),
    TXT: () => ({ TXTRecords: v.map((s) => ({ value: s.match(/[\s\S]{1,255}/g) })) }),
    SRV: () => ({ SRVRecords: v.map(parseSrv) }),
    CAA: () => ({ caaRecords: v.map(parseCaa) }),
    NS: () => ({ NSRecords: v.map((nsdname) => ({ nsdname })) }),
    PTR: () => ({ PTRRecords: v.map((ptrdname) => ({ ptrdname })) }),
  }[rr.type];
  return { TTL: Math.max(rr.ttl, 30), ...body() };
}

export default {
  id: 'azure', name: 'Azure DNS', fields: ['azureTenantId', 'azureClientId', 'azureSubscriptionId'], secrets: ['azureClientSecret'], gapMs: 120,
  create(cfg, { http }) {
    const [tenant, client, sub] = ['azureTenantId', 'azureClientId', 'azureSubscriptionId'].map((k) => cfg[k].trim());
    if (![tenant, client, sub].every((x) => GUID.test(x))) throw new DnsError('invalid_config');
    const secret = cfg.azureClientSecret.trim();
    const auth = {
      type: 'token',
      provider: {
        key: `domain-dns:azure:${digest(`${tenant}:${client}:${secret}`)}`,
        fetch: async () => {
          const res = await http.connectors.rest.request({
            url: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, method: 'POST', timeoutMs: 10_000,
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'client_credentials', client_id: client, client_secret: secret, scope: `${MGMT}/.default` }).toString(),
          });
          if (res.status !== 200 || !res.body?.access_token) throw Object.assign(new DnsError('AUTH'), { code: 'AUTH' });
          return { token: res.body.access_token, expiresInMs: Math.max((Number(res.body.expires_in) || 3600) - 60, 60) * 1000 };
        },
      },
    };
    const call = async (method, path, json) => (await http.ok({ baseUrl: MGMT, path, method, json, auth })).body;
    const paged = async (path) => {
      const out = [];
      let next = path;
      for (let i = 0; i < 30 && next; i++) {
        const b = await call('GET', next);
        out.push(...(b?.value ?? []));
        next = null;
        if (b?.nextLink) { const u = new URL(b.nextLink); if (u.origin === MGMT) next = `${u.pathname}${u.search}`; }
      }
      return out;
    };
    const listZones = async () => (await paged(`/subscriptions/${sub}/providers/Microsoft.Network/dnszones?api-version=${VERSION}`))
      .filter((z) => z.properties?.zoneType !== 'Private')
      .map((z) => ({ id: z.id, name: z.name.toLowerCase(), nameServers: (z.properties?.nameServers ?? []).map(noDot) }));
    const zonePath = (zone) => { if (!ZONE_ID.test(zone.id)) throw new DnsError('invalid_zone'); return zone.id.split('/').map(encodeURIComponent).join('/'); };
    const recordPath = (zone, rr) => `${zonePath(zone)}/${rr.type}/${encodeURIComponent(relative(rr.name, zone.name))}?api-version=${VERSION}`;
    return {
      test: async () => ({ zones: (await listZones()).map((z) => z.name) }),
      listZones,
      async listRrsets(zone) {
        return (await paged(`${zonePath(zone)}/all?api-version=${VERSION}`)).flatMap((r) => {
          const type = String(r.type).split('/').pop();
          if (!TYPES.includes(type)) return [];
          const alias = r.properties?.targetResource?.id;
          return [{ name: fqdn(r.name, zone.name), type, ttl: r.properties?.TTL ?? 0, values: alias ? [alias] : values(type, r.properties ?? {}), ...(alias ? { readOnly: true } : {}) }];
        });
      },
      upsertRrset: async (zone, rr) => { await call('PUT', recordPath(zone, rr), { properties: properties(rr) }); },
      deleteRrset: async (zone, rr) => { await http.ok({ baseUrl: MGMT, path: recordPath(zone, rr), method: 'DELETE', auth, responseType: 'text' }); },
    };
  },
};
