// État en mémoire par instance (instantané + mémoire des alertes) ; persistance Mongo au mieux (mod_netbird_*).
const MAX_INSTANCES = 200;
const states = new Map();

export function stateOf(id) {
  let s = states.get(id);
  if (!s) {
    if (states.size >= MAX_INSTANCES) states.delete(states.keys().next().value);
    s = { snapshot: null, failures: 0, prevStatus: null, peers: new Map(), routers: new Map(), known: null, pending: new Set(), keys: new Set(), expiryAlerted: false, running: null };
    states.set(id, s);
  }
  return s;
}
export const forget = (id) => states.delete(id);

const col = (ctx, id, name) => { try { return ctx.db?.forInstance(id).collection(name) ?? null; } catch { return null; } };
const warn = (ctx, e) => ctx.logger?.warn?.({ err: e.code ?? 'db' }, 'netbird: persistance ignorée');

export async function persistSnapshot(ctx, id, snapshot) {
  try { await col(ctx, id, 'state')?.updateOne({ key: 'last' }, { $set: { value: snapshot, ts: new Date(snapshot.ts) } }, { upsert: true }); } catch (e) { warn(ctx, e); }
}

export async function loadLatest(ctx, id) {
  const s = stateOf(id);
  if (s.snapshot) return s.snapshot;
  try {
    const doc = await col(ctx, id, 'state')?.findOne({ key: 'last' });
    if (doc?.value) s.snapshot = doc.value;
  } catch { /* base indisponible */ }
  return s.snapshot;
}

/** Journal des actions du module (jamais de secret) + événement `netbird.action`. */
export async function record(ctx, instanceId, userId, op, target) {
  const entry = { ts: new Date(), userId: userId ?? null, op, target: String(target ?? '').slice(0, 200) };
  try { await col(ctx, instanceId, 'actions')?.insertOne(entry); } catch (e) { warn(ctx, e); }
  ctx.events.emit('netbird.action', { op, target: entry.target, userId: entry.userId }, { instanceId, severity: 'info', persist: true });
}

export async function loadActions(ctx, instanceId, limit = 50) {
  try { return (await col(ctx, instanceId, 'actions')?.find({}, { sort: { ts: -1 }, limit }).toArray()) ?? []; } catch { return []; }
}
