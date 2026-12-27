// Lecteur XML minimal pour les réponses Route 53 (éléments et texte seulement ; ni attributs utiles, ni DTD, ni entités externes).
import { DnsError } from './errors.js';

const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const unescapeXml = (s) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (_m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e]));
export const escapeXml = (s) => String(s).replace(/[<>&"']/g, (c) => `&${Object.keys(ENT).find((k) => ENT[k] === c)};`);

/** Arbre { name, text, children[] }. */
export function parseXml(src) {
  const root = { name: '', text: '', children: [] };
  const stack = [root];
  const re = /<\?[^>]*\?>|<(\/?)([A-Za-z_][\w:.-]*)[^<>]*?(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(String(src)))) {
    const top = stack[stack.length - 1];
    if (m[4] !== undefined) top.text += unescapeXml(m[4]);
    else if (m[2] === undefined) continue;
    else if (m[1]) { if (stack.length === 1) throw new DnsError('PROTOCOL'); stack.pop(); }
    else {
      const node = { name: m[2], text: '', children: [] };
      top.children.push(node);
      if (!m[3]) { if (stack.length > 20) throw new DnsError('PROTOCOL'); stack.push(node); }
    }
  }
  if (stack.length !== 1 || root.children.length === 0) throw new DnsError('PROTOCOL');
  return root.children[0];
}
export const all = (node, name) => (node?.children ?? []).filter((c) => c.name === name);
export const one = (node, ...path) => path.reduce((n, p) => all(n, p)[0], node);
export const text = (node, ...path) => one(node, ...path)?.text.trim() ?? '';
