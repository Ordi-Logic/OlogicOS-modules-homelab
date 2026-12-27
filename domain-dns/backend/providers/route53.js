import { DnsError, statusCode } from '../errors.js';
import { dot, noDot, TYPES } from '../records.js';
import { canonicalQuery, sigv4 } from '../sign.js';
import { all, escapeXml, one, parseXml, text } from '../xml.js';

const HOST = 'route53.amazonaws.com';
const DOMAINS_HOST = 'route53domains.us-east-1.amazonaws.com';
const decodeName = (n) => noDot(n).replace(/\\(\d{3})/g, (_m, o) => String.fromCharCode(parseInt(o, 8))).toLowerCase();
const quoteTxt = (v) => (v.match(/[\s\S]{1,255}/g) ?? ['']).map((c) => `"${c.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(' ');
export const unquoteTxt = (v) => { const parts = [...String(v).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1')); return parts.length ? parts.join('') : String(v); };

const toWire = (type, v) => {
  if (type === 'TXT') return quoteTxt(v);
  if (['CNAME', 'NS', 'PTR'].includes(type)) return dot(v);
  if (type === 'MX' || type === 'SRV') return dot(v);
  return v;
};
const fromWire = (type, v) => (type === 'TXT' ? unquoteTxt(v) : ['CNAME', 'NS', 'PTR', 'MX', 'SRV'].includes(type) ? noDot(v) : v);

export default {
  id: 'route53', name: 'AWS Route 53', fields: ['awsAccessKeyId'], secrets: ['awsSecretKey'], gapMs: 250,
  create(cfg, { http }) {
    const creds = { accessKeyId: cfg.awsAccessKeyId.trim(), secretAccessKey: cfg.awsSecretKey.trim(), region: 'us-east-1' };
    const api = async (method, path, { query, body } = {}) => {
      const q = canonicalQuery(query);
      const headers = sigv4({ ...creds, service: 'route53', method, host: HOST, path, query: q, body: body ?? '', headers: body ? { 'content-type': 'application/xml' } : {} });
      const res = await http.send({ url: `https://${HOST}${path}${q ? `?${q}` : ''}`, method, headers, body, responseType: 'text' });
      if (res.status >= 400) {
        // Seul le code d'erreur AWS est lu ; jamais le message.
        const code = /<Code>([A-Za-z]+)<\/Code>/.exec(String(res.body))?.[1] ?? '';
        if (/SignatureDoesNotMatch|InvalidClientTokenId|UnrecognizedClient/.test(code)) throw new DnsError('AUTH', res.status);
        if (code === 'InvalidChangeBatch') throw new DnsError('conflict', res.status);
        if (code === 'Throttling' || code === 'PriorRequestNotComplete') throw new DnsError('RATE_LIMIT', res.status);
        throw new DnsError(statusCode(res.status), res.status);
      }
      return parseXml(res.body);
    };
    const listZones = async () => {
      const out = [];
      let marker;
      for (let i = 0; i < 20; i++) {
        const x = await api('GET', '/2013-04-01/hostedzone', { query: { maxitems: 100, marker } });
        for (const z of all(one(x, 'HostedZones'), 'HostedZone')) {
          if (text(z, 'Config', 'PrivateZone') === 'true') continue;
          out.push({ id: text(z, 'Id').replace('/hostedzone/', ''), name: decodeName(text(z, 'Name')), nameServers: [] });
        }
        if (text(x, 'IsTruncated') !== 'true') break;
        marker = text(x, 'NextMarker');
      }
      return out;
    };
    const zonePath = (zone) => { if (!/^[A-Z0-9]{1,32}$/.test(zone.id)) throw new DnsError('invalid_zone'); return `/2013-04-01/hostedzone/${zone.id}`; };
    const listRrsets = async (zone) => {
      const out = [];
      let next = {};
      for (let i = 0; i < 50; i++) {
        const x = await api('GET', `${zonePath(zone)}/rrset`, { query: { maxitems: 300, ...next } });
        for (const s of all(one(x, 'ResourceRecordSets'), 'ResourceRecordSet')) {
          const type = text(s, 'Type');
          if (!TYPES.includes(type)) continue;
          const alias = one(s, 'AliasTarget');
          const values = alias ? [noDot(text(alias, 'DNSName'))] : all(one(s, 'ResourceRecords'), 'ResourceRecord').map((r) => fromWire(type, text(r, 'Value')));
          const special = !!alias || !!one(s, 'SetIdentifier');
          out.push({ name: decodeName(text(s, 'Name')), type, ttl: Number(text(s, 'TTL')) || 0, values, ...(special ? { readOnly: true } : {}) });
        }
        if (text(x, 'IsTruncated') !== 'true') break;
        next = { name: text(x, 'NextRecordName'), type: text(x, 'NextRecordType'), identifier: text(x, 'NextRecordIdentifier') || undefined };
      }
      return out;
    };
    const change = (zone, action, rr) => api('POST', `${zonePath(zone)}/rrset`, {
      body: `<?xml version="1.0" encoding="UTF-8"?><ChangeResourceRecordSetsRequest xmlns="https://route53.amazonaws.com/doc/2013-04-01/"><ChangeBatch><Changes><Change><Action>${action}</Action><ResourceRecordSet><Name>${escapeXml(dot(rr.name))}</Name><Type>${rr.type}</Type><TTL>${Math.max(rr.ttl, 30)}</TTL><ResourceRecords>${rr.values.map((v) => `<ResourceRecord><Value>${escapeXml(toWire(rr.type, v))}</Value></ResourceRecord>`).join('')}</ResourceRecords></ResourceRecordSet></Change></Changes></ChangeBatch></ChangeResourceRecordSetsRequest>`,
    });
    return {
      test: async () => ({ zones: (await listZones()).map((z) => z.name) }),
      listZones,
      listRrsets,
      upsertRrset: (zone, rr) => change(zone, 'UPSERT', rr),
      deleteRrset: (zone, existing) => change(zone, 'DELETE', existing),
      // Domaines enregistrés chez AWS (permission route53domains:GetDomainDetail) ; sinon repli RDAP.
      async domainInfo(name) {
        const body = JSON.stringify({ DomainName: name });
        const base = { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'Route53Domains_v20140515.GetDomainDetail' };
        const headers = sigv4({ ...creds, service: 'route53domains', method: 'POST', host: DOMAINS_HOST, path: '/', body, headers: base });
        const res = await http.send({ url: `https://${DOMAINS_HOST}/`, method: 'POST', headers, body, responseType: 'text' });
        if (res.status !== 200) return null;
        const d = JSON.parse(String(res.body));
        return { expires: d.ExpirationDate ? new Date(d.ExpirationDate * 1000).toISOString() : null, nameServers: (d.Nameservers ?? []).map((n) => n.Name), autoRenew: d.AutoRenew === true, source: 'provider' };
      },
    };
  },
};
