import { cidrMatcher } from './config.js';

/** Règles d'alerte d'une instance : critères cumulatifs, texte littéral (jamais d'expression régulière), seuil sur une fenêtre et silence. */

const text = (v, n) => String(v ?? '').trim().slice(0, n);
const num = (v, d, min, max) => { const n = v === undefined || v === null || v === '' ? d : Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

/** Entrée d'API → règle validée, ou `{ error }`. */
export function cleanRule(input = {}) {
  const rule = {
    name: text(input.name, 80), enabled: input.enabled !== false,
    maxSeverity: num(input.maxSeverity, 7, 0, 7), source: text(input.source, 64), app: text(input.app, 48), contains: text(input.contains, 200),
    fwAction: ['pass', 'block'].includes(input.fwAction) ? input.fwAction : '',
    threshold: num(input.threshold, 1, 1, 10_000), windowSec: num(input.windowSec, 60, 1, 3600), cooldownSec: num(input.cooldownSec, 300, 10, 86_400),
  };
  if (!rule.name) return { error: 'NAME' };
  if ([rule.maxSeverity, rule.threshold, rule.windowSec, rule.cooldownSec].includes(null)) return { error: 'NUMBER' };
  if (rule.maxSeverity === 7 && !rule.source && !rule.app && !rule.contains && !rule.fwAction) return { error: 'NO_CRITERIA' };
  return { rule };
}

/** Critères communs aux règles et au filtre de la vue en direct. */
export function compileMatch({ maxSeverity = 7, source = '', app = '', contains = '', fwAction = '' } = {}) {
  const net = source ? cidrMatcher(source) : null;
  const needle = String(contains).toLowerCase();
  const program = String(app).toLowerCase();
  return (doc) => doc.severity <= maxSeverity
    && (!source || (net ? net.test(doc.sourceIp) : (doc.sourceName === source || doc.host === source)))
    && (!program || String(doc.app ?? '').toLowerCase() === program)
    && (!needle || doc.message.toLowerCase().includes(needle))
    && (!fwAction || doc.fw?.action === fwAction);
}

/** `feed(doc)` → liste des règles qui se déclenchent ; `replace(rules)` conserve les compteurs des règles inchangées. */
export function createEvaluator({ now = Date.now } = {}) {
  let items = new Map();
  return {
    replace(rules) {
      const next = new Map();
      for (const r of rules) {
        if (!r.enabled) continue;
        const id = String(r._id);
        const sig = JSON.stringify([r.maxSeverity, r.source, r.app, r.contains, r.fwAction, r.threshold, r.windowSec, r.cooldownSec]);
        const old = items.get(id);
        next.set(id, old?.sig === sig ? { ...old, rule: r } : { sig, rule: r, match: compileMatch(r), hits: [], quietUntil: 0 });
      }
      items = next;
    },
    feed(doc) {
      const fired = [];
      for (const item of items.values()) {
        if (!item.match(doc)) continue;
        const t = now(); const { threshold, windowSec, cooldownSec } = item.rule;
        item.hits.push(t);
        while (item.hits.length > threshold || (item.hits.length && item.hits[0] <= t - windowSec * 1000)) item.hits.shift();
        if (item.hits.length >= threshold && t >= item.quietUntil) {
          item.quietUntil = t + cooldownSec * 1000;
          fired.push({ rule: item.rule, count: item.hits.length });
          item.hits = [];
        }
      }
      return fired;
    },
  };
}
