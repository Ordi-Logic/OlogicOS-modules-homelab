// Validation et normalisation des entrées. Toute valeur qui finit dans un script, un conteneur ou une URL passe par ici.
export class NbError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

export const CLOUD_URL = 'https://api.netbird.io';
export const VERSIONS = Object.freeze({ server: '0.85.2', dashboard: 'v2.103.1', client: '0.85.2', traefik: 'v3.7.18', backup: '3.22' });
export const SATELLITE_PORT = 3001;

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const HOSTNAME = /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const DOMAIN = /^(?=.{4,253}$)([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,63}$/;
const VERSION = /^v?\d{1,3}\.\d{1,3}\.\d{1,3}$/;

const ensure = (ok, code) => { if (!ok) throw new NbError(code); };
export const assertId = (v) => { ensure(typeof v === 'string' && ID.test(v), 'invalid_id'); return v; };
export const assertHostname = (v) => { if (v === undefined || v === null || v === '') return null; ensure(typeof v === 'string' && HOSTNAME.test(v), 'invalid_hostname'); return v; };
export const assertDomain = (v) => { ensure(typeof v === 'string' && DOMAIN.test(v), 'invalid_domain'); return v.toLowerCase(); };
export const assertEmail = (v) => { ensure(typeof v === 'string' && EMAIL.test(v), 'invalid_email'); return v; };
export const assertVersion = (v) => { ensure(typeof v === 'string' && VERSION.test(v), 'invalid_version'); return v; };

/** URL du serveur NetBird, sans chemin ni identifiants. Vide = NetBird Cloud. */
export function normUrl(v) {
  const raw = String(v ?? '').trim();
  if (!raw) return CLOUD_URL;
  let u;
  try { u = new URL(raw); } catch { throw new NbError('invalid_url'); }
  ensure(['https:', 'http:'].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash && u.pathname === '/', 'invalid_url');
  return u.origin;
}

export function assertCidr(v) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(String(v ?? ''));
  ensure(m && m.slice(1, 5).every((n) => Number(n) <= 255) && Number(m[5]) >= 8 && Number(m[5]) <= 32, 'invalid_cidr');
  return v;
}

/** Adresse NetBird d'un pair, sans le masque que le client ajoute (`100.64.0.1/16`). */
export function plainIp(v) {
  const ip = String(v ?? '').split('/')[0];
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) ? ip : null;
}
