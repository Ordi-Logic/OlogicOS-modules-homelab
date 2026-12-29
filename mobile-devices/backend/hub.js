// Messages destinés aux téléphones (alertes, sonnerie, texte) : file persistée avec expiration, poussée par SSE (`/device/stream`)
// et supprimée à l'accusé de réception. Rien n'est envoyé sans revérifier le jeton : un appareil révoqué est coupé.
import { authenticate } from './pairing.js';
import { newSecret } from './store.js';
import { approvalAad } from './notify.js';

export const TTL_MS = { ring: 2 * 60_000, locate: 2 * 60_000, message: 7 * 86_400_000, alert: 86_400_000, update: 86_400_000 };
export const MAX_PENDING = 100;
const HEARTBEAT_MS = 50_000; // sous le délai d'inactivité habituel des proxys

export const messages = (ctx) => ctx.db.collection('messages');

export function createHub(ctx, { heartbeatMs = HEARTBEAT_MS, now = Date.now } = {}) {
  const open = new Map(); // instanceId → { res, header, timer } ; un seul flux par téléphone
  const frame = (m) => {
    const data = m.kind === 'approval' ? { ...m.data, token: ctx.crypto.decrypt(m.data.token, approvalAad(m.data.ref)) } : m.data;
    return `event: ${m.kind}\ndata: ${JSON.stringify({ ...data, id: m.mid, kind: m.kind, createdAt: m.createdAt })}\n\n`;
  };

  function drop(instanceId) {
    const conn = open.get(String(instanceId));
    if (!conn) return;
    open.delete(String(instanceId));
    clearInterval(conn.timer);
    conn.res.end();
  }

  const stillAllowed = async (instanceId, conn) => {
    try { return (await authenticate(ctx, conn.header)).instance.id === instanceId; } catch { return false; }
  };

  /** Écrit sur le flux du téléphone s'il est toujours autorisé ; vrai si le message est parti. */
  async function push(instanceId, list) {
    const conn = open.get(instanceId);
    if (!conn) return false;
    if (!(await stillAllowed(instanceId, conn))) { drop(instanceId); return false; }
    for (const m of list) conn.res.write(frame(m));
    return true;
  }

  const pending = async (instanceId) => {
    const rows = await messages(ctx).find({ instanceId }).sort({ createdAt: 1 }).toArray();
    return rows.filter((m) => new Date(m.expiresAt).getTime() > now());
  };

  return {
    drop,
    connected: (instanceId) => open.has(String(instanceId)),
    closeAll() { for (const id of [...open.keys()]) drop(id); },

    /** `res` : réponse HTTP brute ; `header` : en-tête Authorization déjà validé par la route. */
    async attach(instanceId, res, header) {
      const id = String(instanceId);
      drop(id);
      const conn = { res, header };
      open.set(id, conn);
      res.on('close', () => { if (open.get(id) === conn) drop(id); });
      conn.timer = setInterval(async () => {
        if (open.get(id) !== conn) return;
        if (await stillAllowed(id, conn)) res.write(': ping\n\n');
        else if (open.get(id) === conn) drop(id);
      }, heartbeatMs);
      conn.timer.unref?.();
      res.write('retry: 5000\n\n');
      await push(id, await pending(id));
    },

    async enqueue(instanceId, kind, data = {}, { expiresAt } = {}) {
      const id = String(instanceId);
      const at = now();
      const msg = { mid: newSecret(12), instanceId: id, kind, data, createdAt: new Date(at), expiresAt: expiresAt ?? new Date(at + TTL_MS[kind]) };
      await messages(ctx).insertOne(msg);
      const rows = await pending(id);
      for (const old of rows.slice(0, Math.max(0, rows.length - MAX_PENDING))) await messages(ctx).deleteOne({ instanceId: id, mid: old.mid });
      const delivered = await push(id, [msg]);
      return { delivered, expiresAt: msg.expiresAt.toISOString() };
    },

    async ack(instanceId, mid) { await messages(ctx).deleteOne({ instanceId: String(instanceId), mid: String(mid) }); },
  };
}
