/** File d'écriture bornée d'une instance : `insertMany` groupés, un seul en cours. `push` → 'ok' | 'full' (accepté, ralentir) | 'dropped'. */
export function createWriter(insert, { batch = 500, flushMs = 1000, softMax = 5000, hardMax = 20_000, onError = () => {} } = {}) {
  let queue = []; let busy = null; let timer = null; let dropped = 0; let stopped = false;
  const waiters = new Set();

  const release = () => { if (queue.length < softMax) { for (const fn of waiters) fn(); waiters.clear(); } };
  const schedule = () => { if (!timer && !stopped) { timer = setTimeout(() => { timer = null; void flush(); }, flushMs); timer.unref?.(); } };

  async function flush() {
    if (busy) return busy;
    if (!queue.length) return undefined;
    busy = (async () => {
      while (queue.length) {
        const docs = queue.splice(0, batch);
        try { await insert(docs); } catch (e) { dropped += docs.length; onError(e); }
        release();
        if (queue.length < batch && !stopped) break;
      }
    })().finally(() => { busy = null; if (queue.length) schedule(); });
    return busy;
  }

  return {
    push(doc) {
      if (stopped || queue.length >= hardMax) { dropped++; return 'dropped'; }
      queue.push(doc);
      if (queue.length >= batch) void flush(); else schedule();
      return queue.length >= softMax ? 'full' : 'ok';
    },
    onDrain: (fn) => { waiters.add(fn); release(); },
    flush,
    /** Vide la file puis refuse les nouveaux messages. */
    async stop({ discard = false } = {}) { stopped = true; clearTimeout(timer); timer = null; if (discard) queue = []; while (busy || queue.length) await flush(); release(); },
    takeDropped() { const n = dropped; dropped = 0; return n; },
    size: () => queue.length,
  };
}
