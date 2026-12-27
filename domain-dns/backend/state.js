// État en mémoire par instance, adossé à la collection `state` (un document par clé) ; journal dans `actions`.
const MAX_INSTANCES = 200;
const states = new Map();

export function stateOf(id) {
  let s = states.get(id);
  if (!s) {
    if (states.size >= MAX_INSTANCES) states.delete(states.keys().next().value);
    s = { mem: new Map(), lastAt: 0, failures: 0, running: null, ddnsRun: null, lock: Promise.resolve() };
    states.set(id, s);
  }
  return s;
}
export const forget = (id) => states.delete(id);

export function withLock(id, fn) {
  const s = stateOf(id);
  const run = s.lock.then(fn, fn);
  s.lock = run.catch(() => {});
  return run;
}

const col = (ctx, id, name) => { try { return ctx.db?.forInstance(id).collection(name) ?? null; } catch { return null; } };

export async function load(ctx, id, key) {
  const { mem } = stateOf(id);
  if (mem.has(key)) return mem.get(key);
  try {
    const doc = await col(ctx, id, 'state')?.findOne({ key });
    if (doc) { mem.set(key, doc.value); return doc.value; }
  } catch { /* base indisponible */ }
  return null;
}
export async function save(ctx, id, key, value) {
  stateOf(id).mem.set(key, value);
  try { await col(ctx, id, 'state')?.updateOne({ key }, { $set: { value, ts: new Date() } }, { upsert: true }); }
  catch (e) { ctx.logger?.warn?.({ err: e.code ?? 'db' }, 'domain-dns: persistance ignorée'); }
}

export async function loadActions(ctx, id, limit = 50) {
  try {
    const rows = await col(ctx, id, 'actions')?.find({}, { sort: { ts: -1 }, limit }).toArray();
    return (rows ?? []).map(({ _id, instanceId, ...r }) => ({ ...r, ts: new Date(r.ts).toISOString() }));
  } catch { return []; }
}

export const emit = (ctx, instance, type, payload, severity = 'info', persist = true) => ctx.events.emit(`domain-dns.${type}`, payload, { instanceId: instance.id, severity, persist });

/** `target` ne contient jamais de secret ni de valeur d'enregistrement (zone, type, nom). */
export async function audit(ctx, instance, action, target, result, user) {
  try { await col(ctx, instance.id, 'actions')?.insertOne({ ts: new Date(), user: user ?? null, action, target, result }); } catch { /* best-effort */ }
  emit(ctx, instance, 'action', { action, target, result, by: user ?? null });
}
