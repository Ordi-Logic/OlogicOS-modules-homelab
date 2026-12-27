import { isIP } from 'node:net';
import { CertError } from './errors.js';

const LABEL = '[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?';
const DNS_RE = new RegExp(`^(\\*\\.)?(${LABEL}\\.)*${LABEL}$`);
export const MAX_NAMES = 50;

/** Noms d'un certificat : minuscules, sans doublon. `acme` refuse les IP et les noms sans domaine public. */
export function parseNames(input, { acme = false } = {}) {
  const list = (Array.isArray(input) ? input : []).map((n) => String(n).trim().toLowerCase().replace(/\.$/, '')).filter(Boolean);
  const names = [...new Set(list)];
  if (!names.length || names.length > MAX_NAMES) throw new CertError('invalid_names');
  for (const n of names) {
    const ip = isIP(n) !== 0;
    if (!ip && (n.length > 253 || !DNS_RE.test(n))) throw new CertError('invalid_names');
    if (acme && (ip || !n.replace(/^\*\./, '').includes('.'))) throw new CertError('invalid_names_public');
  }
  return names;
}
