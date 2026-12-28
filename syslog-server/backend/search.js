import net from 'node:net';
import { ObjectId } from 'mongodb';

/** Requêtes sur les messages d'une instance : filtres validés, texte échappé, curseur (date + _id), durée bornée. */

const MAX_TIME_MS = 10_000;
const RANGES = { '1h': 3_600_000, '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 };
export const RANGE_KEYS = Object.keys(RANGES);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const date = (v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
const fail = (code) => Object.assign(new Error(code), { code });

export function buildFilter(q = {}) {
  const f = {};
  const from = date(q.from) ?? (RANGES[q.range] ? new Date(Date.now() - RANGES[q.range]) : null);
  const to = date(q.to);
  if (from || to) f.receivedAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  const sev = Number(q.severity);
  if (q.severity !== undefined && q.severity !== '' && Number.isInteger(sev) && sev >= 0 && sev < 7) f.severity = { $lte: sev };
  if (q.source) { if (net.isIP(String(q.source))) f.sourceIp = String(q.source); else f.sourceName = String(q.source).slice(0, 64); }
  if (q.app) f.app = String(q.app).slice(0, 48);
  if (q.q) f.message = { $regex: escapeRe(String(q.q).slice(0, 200)), $options: 'i' };
  if (q.action) f['fw.action'] = String(q.action).slice(0, 8);
  for (const k of ['src', 'dst']) if (q[k]) { if (!net.isIP(String(q[k]))) throw fail('INVALID_INPUT'); f[`fw.${k}`] = String(q[k]); }
  const dport = Number(q.dport);
  if (q.dport !== undefined && q.dport !== '') { if (!Number.isInteger(dport) || dport < 0 || dport > 65535) throw fail('INVALID_INPUT'); f['fw.dport'] = dport; }
  if (q.cursor) {
    const m = /^(\d{1,15})_([a-f0-9]{24})$/.exec(String(q.cursor));
    if (!m) throw fail('INVALID_INPUT');
    const at = new Date(Number(m[1]));
    f.$or = [{ receivedAt: { $lt: at } }, { receivedAt: at, _id: { $lt: new ObjectId(m[2]) } }];
  }
  return f;
}

export const view = ({ _id, instanceId, expiresAt, ...doc }) => ({ id: String(_id), ...doc });

const timeouts = (e) => { throw e?.code === 50 ? fail('TIMEOUT') : e; };

export async function search(collection, query) {
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500);
  const rows = await collection.find(buildFilter(query), { maxTimeMS: MAX_TIME_MS }).sort({ receivedAt: -1, _id: -1 }).limit(limit + 1).toArray().catch(timeouts);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { messages: page.map(view), cursor: rows.length > limit && last ? `${last.receivedAt.getTime()}_${last._id}` : null };
}

/** Synthèse d'une période : totaux par sévérité, source, programme et action pare-feu. `raw` = collection brute du module. */
export async function summarize(raw, instanceId, range = '24h') {
  const span = RANGES[range] ?? RANGES['24h'];
  const top = (field, match = {}) => [{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 10 }];
  const [r = {}] = await raw.aggregate([
    { $match: { instanceId: String(instanceId), receivedAt: { $gte: new Date(Date.now() - span) } } },
    { $facet: {
      total: [{ $count: 'n' }],
      severity: [{ $group: { _id: '$severity', n: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      sources: top('sourceIp'), apps: top('app', { app: { $ne: null } }),
      actions: top('fw.action', { 'fw.action': { $exists: true } }),
      blockedSources: top('fw.src', { 'fw.action': 'block' }), blockedPorts: top('fw.dport', { 'fw.action': 'block', 'fw.dport': { $ne: null } }),
    } },
  ], { maxTimeMS: MAX_TIME_MS, allowDiskUse: true }).toArray().catch(timeouts);
  const list = (rows = []) => rows.map((x) => ({ key: x._id, count: x.n }));
  return { range, total: r.total?.[0]?.n ?? 0, severity: list(r.severity), sources: list(r.sources), apps: list(r.apps), actions: list(r.actions), blockedSources: list(r.blockedSources), blockedPorts: list(r.blockedPorts) };
}
