// Client ACME (RFC 8555) minimal : JWS signés par `node:crypto`, HTTP par le connecteur REST du cœur.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { CertError } from './errors.js';

export const DIRECTORIES = {
  production: 'https://acme-v02.api.letsencrypt.org/directory',
  staging: 'https://acme-staging-v02.api.letsencrypt.org/directory',
};
/** Délai entre deux consultations d'une autorisation ou d'une commande (modifiable en test). */
export const timings = { pollMs: 3000, pollTries: 40 };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const b64 = (v) => Buffer.from(v).toString('base64url');

export const newAccountKey = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });

export function createAcme({ rest, directoryUrl, accountKeyPem, kid = null, signal }) {
  const key = createPrivateKey(accountKeyPem);
  const { crv, kty, x, y } = createPublicKey(key).export({ format: 'jwk' });
  const jwk = { crv, kty, x, y };
  const thumbprint = createHash('sha256').update(JSON.stringify(jwk)).digest('base64url');
  let directory = null; let nonce = null; let account = kid;

  const call = async (opts) => {
    if (signal?.aborted) throw new CertError('ABORTED', 500);
    try { return await rest.request({ timeoutMs: 20_000, ...opts }); } catch (e) { throw new CertError(e.code ?? 'ACME_UNREACHABLE', 502); }
  };
  /** Problème ACME → code court (`urn:ietf:params:acme:error:rateLimited` → `acme_rateLimited`). Le détail du serveur ne sort pas. */
  const problem = (body) => new CertError(`acme_${/error:([A-Za-z]{1,40})$/.exec(String(body?.type))?.[1] ?? 'error'}`, 502);

  async function dir() {
    if (!directory) {
      const r = await call({ url: directoryUrl });
      if (!r.ok || !r.body?.newOrder) throw new CertError('ACME_UNREACHABLE', 502);
      directory = r.body;
    }
    return directory;
  }

  /** `payload` null = POST-as-GET. Un `badNonce` est rejoué avec le nonce frais fourni par le serveur. */
  async function post(url, payload, attempt = 0) {
    if (!nonce) nonce = (await call({ url: (await dir()).newNonce, method: 'HEAD' })).headers['replay-nonce'];
    const header = { alg: 'ES256', nonce, url, ...(account ? { kid: account } : { jwk }) };
    nonce = null;
    const protectedPart = b64(JSON.stringify(header));
    const body = payload === null ? '' : b64(JSON.stringify(payload));
    const signature = b64(sign('sha256', Buffer.from(`${protectedPart}.${body}`), { key, dsaEncoding: 'ieee-p1363' }));
    const r = await call({ url, method: 'POST', headers: { 'content-type': 'application/jose+json' }, body: JSON.stringify({ protected: protectedPart, payload: body, signature }) });
    nonce = r.headers['replay-nonce'] ?? null;
    if (r.ok) return r;
    if (attempt < 3 && String(r.body?.type).endsWith(':badNonce')) return post(url, payload, attempt + 1);
    throw problem(r.body);
  }

  async function poll(url, pending) {
    for (let i = 0; i < timings.pollTries; i++) {
      const { body } = await post(url, null);
      if (!pending.includes(body.status)) return body;
      await sleep(timings.pollMs);
    }
    throw new CertError('acme_timeout', 504);
  }

  return {
    thumbprint,
    ping: async () => { await dir(); },
    keyAuthorization: (token) => `${token}.${thumbprint}`,
    /** Valeur du TXT `_acme-challenge` pour DNS-01. */
    dnsValue: (token) => createHash('sha256').update(`${token}.${thumbprint}`).digest('base64url'),
    /** Crée le compte (ou retrouve celui de cette clé) et retourne son URL. */
    async register(email) {
      account = null;
      const r = await post((await dir()).newAccount, { termsOfServiceAgreed: true, ...(email ? { contact: [`mailto:${email}`] } : {}) });
      account = r.headers.location;
      if (!account) throw new CertError('acme_error', 502);
      return account;
    },
    async newOrder(names) {
      const r = await post((await dir()).newOrder, { identifiers: names.map((value) => ({ type: 'dns', value })) });
      return { url: r.headers.location, order: r.body };
    },
    order: async (url) => (await post(url, null)).body,
    authorization: async (url) => (await post(url, null)).body,
    /** Demande la vérification d'un défi puis attend le verdict de l'autorisation. */
    async validate(authzUrl, challengeUrl) {
      await post(challengeUrl, {});
      const authz = await poll(authzUrl, ['pending', 'processing']);
      if (authz.status !== 'valid') throw problem(authz.challenges?.find((c) => c.error)?.error ?? { type: 'error:unauthorized' });
    },
    /** Finalise la commande et retourne la chaîne PEM. */
    async finalize(orderUrl, csrDer) {
      let order = await poll(orderUrl, ['pending']);
      if (order.status === 'ready') {
        await post(order.finalize, { csr: b64(csrDer) });
        order = await poll(orderUrl, ['ready', 'processing']);
      }
      if (order.status !== 'valid' || !order.certificate) throw new CertError('acme_orderInvalid', 502);
      const r = await post(order.certificate, null);
      return String(r.body);
    },
  };
}
