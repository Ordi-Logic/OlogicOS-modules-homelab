// Tout le trafic passe par ctx.connectors.rest, vers des hôtes FIXES choisis par l'adaptateur (aucune URL saisie).
// File sérielle par instance pour respecter les limites de débit.
import { DnsError, statusCode } from './errors.js';

let throttle = true;
export const setThrottle = (on) => { throttle = on === true; };
const queues = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function enqueue(key, gap, fn) {
  const q = queues.get(key) ?? { tail: Promise.resolve(), last: 0 };
  queues.set(key, q);
  const run = async () => {
    const wait = throttle ? q.last + gap - Date.now() : 0;
    if (wait > 0) await sleep(wait);
    try { return await fn(); } finally { q.last = Date.now(); }
  };
  const p = q.tail.then(run, run);
  q.tail = p.catch(() => {});
  if (queues.size > 300) for (const [k, v] of queues) if (Date.now() - v.last > 600_000) queues.delete(k);
  return p;
}

export function createHttp(ctx, { key = 'default', gapMs = 120, timeoutMs = 15_000, signal } = {}) {
  /** `send(opts)` → réponse brute (tout statut). `ok(opts)` → réponse 2xx, sinon DnsError(code). */
  const send = (opts) => enqueue(key, gapMs, async () => {
    if (signal?.aborted) throw new DnsError('TIMEOUT');
    try { return await ctx.connectors.rest.request({ timeoutMs, maxBytes: 8 * 1024 * 1024, ...opts }); }
    catch (e) { throw new DnsError(typeof e.code === 'string' ? e.code : 'CONNECT'); }
  });
  const ok = async (opts) => {
    const res = await send(opts);
    if (res.status >= 400 || res.status < 200) throw new DnsError(statusCode(res.status), res.status);
    return res;
  };
  return { send, ok, connectors: ctx.connectors };
}
