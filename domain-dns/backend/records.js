// Modèle commun : un ensemble d'enregistrements { name (FQDN sans point final), type, ttl, values[] (format « présentation ») }.
//   MX « 10 mail.example.com » · SRV « prio poids port cible » · CAA « drapeau étiquette "valeur" » · TXT texte brut (sans guillemets).
import { DnsError } from './errors.js';

export const TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'CAA', 'NS', 'PTR'];
const LABEL = '[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?';
const HOST = new RegExp(`^${LABEL}(?:\\.${LABEL})*$`);
const NAME = new RegExp(`^(?:\\*\\.)?${LABEL}(?:\\.${LABEL})*$`);
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6 = /^[0-9a-fA-F:]{2,39}$/;
const bad = (code = 'invalid_input') => new DnsError(code);

export const noDot = (s) => String(s ?? '').replace(/\.$/, '');
export const dot = (s) => `${noDot(s)}.`;
export const isIpv4 = (s) => IPV4.test(s);
export const isIpv6 = (s) => IPV6.test(s) && s.includes(':') && s.split(':').length <= 8 && (s.match(/::/g) ?? []).length <= 1;
export const isHost = (s) => noDot(s).length <= 253 && HOST.test(noDot(s));

/** `@`, nom relatif ou complet → FQDN en minuscules. */
export function fqdn(name, zone) {
  const n = noDot(String(name ?? '').trim().toLowerCase());
  if (!n || n === '@') return zone;
  if (n === zone || n.endsWith(`.${zone}`)) return n;
  return `${n}.${zone}`;
}
/** FQDN → nom relatif à la zone (`apex` pour la racine). */
export const relative = (name, zone, apex = '@') => (name === zone ? apex : name.slice(0, -(zone.length + 1)));

const uint = (s, max = 65535) => (/^\d{1,5}$/.test(s) && Number(s) <= max ? Number(s) : null);

export function parseMx(v) {
  const [p, h, extra] = String(v).trim().split(/\s+/);
  if (extra !== undefined || uint(p ?? '') === null || !isHost(h ?? '')) throw bad('invalid_content');
  return { priority: Number(p), host: noDot(h) };
}
export function parseSrv(v) {
  const [p, w, port, h, extra] = String(v).trim().split(/\s+/);
  if (extra !== undefined || [p, w, port].some((x) => uint(x ?? '') === null) || !(h === '.' || isHost(h ?? ''))) throw bad('invalid_content');
  return { priority: Number(p), weight: Number(w), port: Number(port), target: h === '.' ? '.' : noDot(h) };
}
export function parseCaa(v) {
  const m = /^(\d{1,3})\s+(issue|issuewild|iodef)\s+"?([^"\u0000-\u001F]{0,255})"?$/.exec(String(v).trim());
  if (!m || Number(m[1]) > 255) throw bad('invalid_content');
  return { flags: Number(m[1]), tag: m[2], value: m[3] };
}

function value(type, raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048 || /[\u0000-\u001F\u007F]/.test(raw)) throw bad('invalid_content');
  if (type === 'TXT') return raw;
  const v = raw.trim();
  if (type === 'A') { if (!isIpv4(v)) throw bad('invalid_content'); return v; }
  if (type === 'AAAA') { if (!isIpv6(v)) throw bad('invalid_content'); return v.toLowerCase(); }
  if (type === 'MX') { const m = parseMx(v); return `${m.priority} ${m.host}`; }
  if (type === 'SRV') { const s = parseSrv(v); return `${s.priority} ${s.weight} ${s.port} ${s.target}`; }
  if (type === 'CAA') { const c = parseCaa(v); return `${c.flags} ${c.tag} "${c.value}"`; }
  if (!isHost(v)) throw bad('invalid_content');
  return noDot(v);
}

/** Valide AVANT tout appel réseau. Retourne l'ensemble normalisé. */
export function buildRrset(input, zone) {
  const type = String(input.type ?? '').toUpperCase();
  if (!TYPES.includes(type)) throw bad('invalid_type');
  const raw = String(input.name ?? '').trim();
  if (raw !== '@' && !NAME.test(noDot(raw))) throw bad('invalid_name');
  const name = fqdn(raw, zone);
  if (name.length > 253) throw bad('invalid_name');
  if (!Array.isArray(input.values) || input.values.length === 0 || input.values.length > 20) throw bad('invalid_content');
  const values = [...new Set(input.values.map((v) => value(type, v)))];
  if (type === 'CNAME' && (values.length > 1 || name === zone)) throw bad('invalid_content');
  const ttl = input.ttl === undefined || input.ttl === null ? 3600 : Number(input.ttl);
  if (!Number.isInteger(ttl) || (ttl !== 1 && (ttl < 30 || ttl > 86400))) throw bad('invalid_ttl');
  return { name, type, ttl, values, ...(typeof input.proxied === 'boolean' ? { proxied: input.proxied } : {}) };
}

/** Regroupe des enregistrements unitaires en ensembles (fournisseurs « un identifiant par valeur »). */
export function group(rows) {
  const map = new Map();
  for (const r of rows) {
    const k = `${r.name}|${r.type}`;
    let s = map.get(k);
    if (!s) { s = { name: r.name, type: r.type, ttl: r.ttl, values: [], ...(r.proxied === undefined ? {} : { proxied: r.proxied }), ...(r.readOnly ? { readOnly: true } : {}) }; map.set(k, s); }
    s.values.push(r.value);
  }
  return [...map.values()];
}

/** Aligne des enregistrements unitaires sur les valeurs voulues : modifie, crée, puis supprime l'excédent. */
export async function syncValues(existing, values, { create, update, remove }, changed = () => false) {
  const left = [...existing];
  const missing = [];
  for (const v of values) {
    const i = left.findIndex((r) => r.value === v);
    if (i < 0) missing.push(v);
    else { const [r] = left.splice(i, 1); if (changed(r)) await update(r, v); }
  }
  for (const v of missing) { const r = left.shift(); if (r) await update(r, v); else await create(v); }
  for (const r of left) await remove(r);
}

/** Liste de noms (virgules, espaces, retours ligne). */
export function parseNames(raw, max = 20) {
  const out = [];
  for (const n of String(raw ?? '').toLowerCase().split(/[\s,;]+/)) {
    const v = noDot(n);
    if (v && v.includes('.') && isHost(v) && !out.includes(v)) out.push(v);
  }
  return out.slice(0, max);
}

export const zoneFor = (zones, name) => zones.filter((z) => name === z.name || name.endsWith(`.${z.name}`)).sort((a, b) => b.name.length - a.name.length)[0] ?? null;
