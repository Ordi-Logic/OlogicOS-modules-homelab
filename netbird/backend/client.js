// Client de l'API NetBird : tout passe par ctx.connectors.rest. Le jeton vient de la config d'instance déjà déchiffrée ; il n'est
// ni journalisé ni renvoyé. Aucun texte distant n'est relayé : uniquement des codes bornés.
import { NbError, normUrl } from './validate.js';

const MASK = '********';

export function mapStatus(status) {
  if (status === 401) return 'AUTH';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409 || status === 412) return 'CONFLICT';
  if (status === 429) return 'RATE_LIMIT';
  if (status === 400 || status === 422) return 'invalid_request';
  return `http_${status}`;
}

async function send(ctx, { baseUrl, path, method = 'GET', query, json, token, timeoutMs = 15_000 }) {
  try {
    return await ctx.connectors.rest.request({
      baseUrl: `${baseUrl}/api/`, path, method, query, json, timeoutMs, maxBytes: 8 * 1024 * 1024,
      headers: { accept: 'application/json' }, ...(token ? { auth: { type: 'header', name: 'Authorization', value: `Token ${token}` } } : {}),
    });
  } catch (e) { throw new NbError(e.code ?? 'CONNECT'); }
}

/** Client lié à une instance : `call(method, path, { query, json })` → corps JSON, ou NbError(code). */
export function createClient(cfg, ctx) {
  const baseUrl = normUrl(cfg.serverUrl);
  const token = typeof cfg.apiToken === 'string' ? cfg.apiToken.trim() : '';
  if (!token || token === MASK || token.length > 4096 || /[\s\u0000-\u001F]/.test(token)) throw new NbError('AUTH');
  const call = async (method, path, opts = {}) => {
    if (path.includes('..') || path.startsWith('/') || path.includes('//')) throw new NbError('invalid_request');
    const res = await send(ctx, { baseUrl, path, method, token, ...opts });
    if (res.status >= 400) throw new NbError(mapStatus(res.status), res.status);
    return res.body;
  };
  return { baseUrl, call, get: (path, query) => call('GET', path, { query }) };
}

/** Création du premier compte d'un serveur fraîchement déployé (sans authentification, tant qu'aucun compte n'existe). */
export async function setupOwner(ctx, baseUrl, { email, name, password }) {
  const res = await send(ctx, { baseUrl, path: 'setup', method: 'POST', json: { email, name, password, create_pat: true, pat_expire_in: 365 } });
  if (res.status >= 400) throw new NbError(res.status === 412 ? 'ALREADY_SETUP' : mapStatus(res.status), res.status);
  const token = res.body?.personal_access_token;
  if (typeof token !== 'string' || !token) throw new NbError('SETUP_NO_TOKEN');
  return token;
}
