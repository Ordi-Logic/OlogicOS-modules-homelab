import { randomUUID } from 'node:crypto';
import { compileMatch } from './rules.js';

/** Vue en direct PRIVÉE (`emitToUser`, jamais le bus) : abonnement par socket, filtre, lots bornés, messages omis comptés. */

export const MAX_PER_SOCKET = 3;
const MAX_LIFETIME_MS = 60 * 60_000;
const FLUSH_MS = 500;
const MAX_PENDING = 200;
const fail = (code) => Object.assign(new Error(code), { code });

export const canSee = (user, inst) => user?.role === 'admin' || inst.visibility !== 'private' || String(inst.ownerId ?? '') === String(user?._id ?? user?.id ?? '-');

export function createLive({ emit, flushMs = FLUSH_MS }) {
  const streams = new Map(); // streamId → { userId, socketId, instanceId, match, batch, dropped, until }
  let timer = null;

  const close = (id, reason) => {
    const s = streams.get(id);
    if (!s) return;
    streams.delete(id);
    if (reason) emit(s.userId, { streamId: id, ended: true, reason });
    if (!streams.size) { clearInterval(timer); timer = null; }
  };
  const closeWhere = (fn, reason) => { for (const [id, s] of [...streams]) if (fn(s)) close(id, reason); };

  function flush() {
    const now = Date.now();
    for (const [id, s] of [...streams]) {
      if (s.batch.length || s.dropped) { emit(s.userId, { streamId: id, messages: s.batch, dropped: s.dropped }); s.batch = []; s.dropped = 0; }
      if (now >= s.until) close(id, 'expired');
    }
  }

  return {
    subscribe({ user, socketId }, instanceId, filter) {
      if ([...streams.values()].filter((s) => s.socketId === socketId).length >= MAX_PER_SOCKET) throw fail('too_many_streams');
      const streamId = randomUUID();
      const severity = Number(filter?.severity);
      const match = compileMatch({ maxSeverity: Number.isInteger(severity) && severity >= 0 && severity <= 7 ? severity : 7, source: String(filter?.source ?? '').slice(0, 64), app: String(filter?.app ?? '').slice(0, 48), contains: String(filter?.q ?? '').slice(0, 200), fwAction: ['pass', 'block'].includes(filter?.action) ? filter.action : '' });
      streams.set(streamId, { userId: String(user._id ?? user.id), socketId, instanceId: String(instanceId), match, batch: [], dropped: 0, until: Date.now() + MAX_LIFETIME_MS });
      if (!timer) { timer = setInterval(flush, flushMs); timer.unref?.(); }
      return { streamId };
    },
    unsubscribe(socketId, streamId) { if (streams.get(streamId)?.socketId === socketId) close(streamId); },
    publish(instanceId, doc) {
      for (const s of streams.values()) {
        if (s.instanceId !== instanceId || !s.match(doc)) continue;
        if (s.batch.length >= MAX_PENDING) { s.dropped++; continue; }
        const { instanceId: _i, expiresAt: _e, ...rest } = doc;
        s.batch.push({ ...rest, id: String(doc._id) });
      }
    },
    closeSocket: (socketId) => closeWhere((s) => s.socketId === socketId),
    closeInstance: (instanceId) => closeWhere((s) => s.instanceId === String(instanceId), 'closed'),
    closeAll: () => closeWhere(() => true),
    count: () => streams.size,
  };
}

/** Branche les messages client (`realtime:session`) ; les viewers sont refusés par le cœur. */
export function registerLive(ctx, live) {
  if (!ctx.realtime?.onClientMessage) return;
  ctx.realtime.onClientMessage('syslog-server.live-subscribe', async ({ user, socketId }, a = {}) => {
    if (typeof a.instanceId !== 'string') throw fail('invalid_input');
    const inst = await ctx.getInstance(a.instanceId).catch(() => null);
    if (!inst || !canSee(user, inst)) throw fail('NOT_FOUND');
    return live.subscribe({ user, socketId }, inst.id, a.filter);
  });
  ctx.realtime.onClientMessage('syslog-server.live-unsubscribe', async ({ socketId }, a = {}) => { live.unsubscribe(socketId, a.streamId); return {}; });
  ctx.realtime.onSocketDisconnect(({ socketId }) => live.closeSocket(socketId));
}
