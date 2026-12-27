// Signatures des API (node:crypto seulement) : AWS SigV4, JWT RS256 (compte de service Google), HMAC-SHA1 (DNS Made Easy).
import { createHash, createHmac, createSign } from 'node:crypto';

const sha256 = (v) => createHash('sha256').update(v).digest('hex');
const hmac = (key, v) => createHmac('sha256', key).update(v).digest();
/** Encodage RFC 3986 exigé par SigV4. */
export const rfc3986 = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const canonicalQuery = (q = {}) => Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== '')
  .map(([k, v]) => [rfc3986(k), rfc3986(String(v))]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map((p) => p.join('=')).join('&');

/** En-têtes SigV4. `path` est déjà encodé ; `query` est la chaîne canonique ; `host` est signé (undici le pose lui-même). */
export function sigv4({ method, host, path, query = '', headers = {}, body = '', accessKeyId, secretAccessKey, region, service, now = new Date() }) {
  const amzDate = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const all = { ...headers, host, 'x-amz-date': amzDate };
  const names = Object.keys(all).map((k) => k.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(all).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const signed = names.join(';');
  const canonical = [method, path, query, names.map((n) => `${n}:${lower[n]}\n`).join(''), signed, sha256(body)].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  const { host: _h, ...out } = lower;
  return { ...out, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}` };
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export function jwtRS256(claims, privateKey) {
  const head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claims)}`;
  return `${head}.${createSign('RSA-SHA256').update(head).sign(privateKey, 'base64url')}`;
}

export const hmacSha1Hex = (key, v) => createHmac('sha1', key).update(v).digest('hex');
export const digest = sha256;
