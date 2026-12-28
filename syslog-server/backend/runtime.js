import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { readConfig, stripV6, TRANSPORTS } from './config.js';
import { parseMessage, createFramer } from './parse.js';
import { parseFilterlog } from './filterlog.js';
import { createEvaluator } from './rules.js';
import { createWriter } from './writer.js';
import { createLive } from './live.js';
import { search, summarize } from './search.js';

const MOD = 'syslog-server';
const DAY_MS = 86_400_000;
const MAX_REJECTED = 500;
const RATE_WINDOW = 60;
const DROP_REPORT_MS = 60_000;

/**
 * État d'exécution des serveurs syslog (un par instance) : écoutes du cœur (`ctx.listeners`, un site par transport),
 * liste d'autorisation, écriture groupée, règles d'alerte, vue en direct. Le job `sync` (10 s) rapproche l'état de la configuration.
 * Le contenu des messages est une donnée non fiable : jamais écrit dans les journaux serveur ni dans les événements.
 */
export function createRuntime({ now = Date.now, writerOptions = {} } = {}) {
  const servers = new Map();
  let ctx = null;
  let live = null;
  const db = (id) => ctx.db.forInstance(id);
  const emit = (type, st, payload, opts = {}) => ctx.events.emit(`${MOD}.${type}`, { instanceId: st.id, name: st.name, ...payload }, { instanceId: st.id, ...opts });

  async function ensureIndexes() {
    const col = ctx.db.collection('messages');
    await col.createIndex({ expiresAt: 1 }, { name: 'expiresAt_ttl', expireAfterSeconds: 0 });
    await col.createIndex({ instanceId: 1, receivedAt: -1, _id: -1 }, { name: 'instance_time' });
    await col.createIndex({ instanceId: 1, sourceIp: 1, receivedAt: -1 }, { name: 'instance_source_time' });
    await col.createIndex({ instanceId: 1, severity: 1, receivedAt: -1 }, { name: 'instance_severity_time' });
  }

  function make(id) {
    const st = {
      id, name: '', cfg: null, errors: [], health: { status: 'unknown', issues: [] }, flags: new Set(), chain: Promise.resolve(),
      links: Object.fromEntries(TRANSPORTS.map((t) => [t, { bound: false, sig: null, status: null, error: null, closing: false, sockets: new Set() }])),
      rejected: new Map(), counters: { received: 0, rejected: 0, dropped: 0, unparsed: 0, errors: 0 },
      rate: new Array(RATE_WINDOW).fill(0), rateAt: 0, evaluator: createEvaluator({ now }), lastDropReport: 0, pendingDrops: 0, retention: null,
    };
    st.writer = createWriter((docs) => db(id).collection('messages').insertMany(docs), {
      ...writerOptions, onError: (e) => ctx.logger.warn?.({ instanceId: id, code: e?.code }, 'Syslog : écriture impossible'),
    });
    return st;
  }

  // --- réception ----------------------------------------------------------------------------------------------------
  const sourceOf = (st, ip) => st.cfg?.sources.find((s) => s.test(ip)) ?? null;

  function reject(st, ip, transport) {
    st.counters.rejected++;
    const r = st.rejected.get(ip) ?? { ip, count: 0, transport };
    r.count++; r.last = new Date(now()); r.transport = transport;
    st.rejected.delete(ip); st.rejected.set(ip, r); // le plus récent en dernier
    if (st.rejected.size > MAX_REJECTED) st.rejected.delete(st.rejected.keys().next().value);
  }

  function tick(st) {
    const sec = Math.floor(now() / 1000);
    for (let s = Math.max(st.rateAt + 1, sec - RATE_WINDOW + 1); s <= sec; s++) st.rate[s % RATE_WINDOW] = 0;
    st.rateAt = Math.max(st.rateAt, sec);
    return sec % RATE_WINDOW;
  }

  /** Retourne 'full' quand le lecteur TCP doit patienter. */
  function ingest(st, source, ip, transport, data) {
    const msg = parseMessage(data, { now: new Date(now()) });
    if (!msg) return 'ok';
    const receivedAt = new Date(now());
    const { format, ...fields } = msg;
    const doc = { _id: new ObjectId(), receivedAt, expiresAt: new Date(receivedAt.getTime() + st.cfg.retentionDays * DAY_MS), sourceIp: ip, sourceName: source.name || null, transport, ...fields };
    if (msg.app === 'filterlog') { const fw = parseFilterlog(msg.message); if (fw) doc.fw = fw; }
    const result = st.writer.push(doc);
    if (result === 'dropped') { st.counters.dropped++; st.pendingDrops++; return 'full'; }
    st.counters.received++;
    if (format === 'raw') st.counters.unparsed++;
    if (doc.severity <= 3) st.counters.errors++;
    st.rate[tick(st)]++;
    live?.publish(st.id, doc);
    for (const { rule, count } of st.evaluator.feed(doc)) {
      emit('rule_matched', st, { ruleId: String(rule._id), rule: rule.name, count, sourceIp: ip, source: source.name || doc.host || ip, level: doc.severity }, { severity: 'warning' });
    }
    return result;
  }

  function onDatagram(st, data, udp) {
    if (!st.cfg || st.links.udp.closing) return;
    const ip = stripV6(udp.clientIp);
    const source = sourceOf(st, ip);
    if (!source) { reject(st, ip, 'udp'); return; }
    ingest(st, source, ip, 'udp', data);
  }

  function onSocket(st, transport, socket, clientIp) {
    const link = st.links[transport];
    const ip = stripV6(clientIp);
    const source = st.cfg && !link.closing ? sourceOf(st, ip) : null;
    if (!source) { if (st.cfg && !link.closing) reject(st, ip, transport); socket.destroy(); return; }
    const framer = createFramer();
    const entry = { socket, ip };
    link.sockets.add(entry);
    socket.setKeepAlive?.(true, 60_000);
    const feed = (frames) => {
      let slow = false;
      for (const f of frames) if (ingest(st, sourceOf(st, ip) ?? source, ip, transport, f) === 'full') slow = true;
      if (slow && !socket.destroyed) { socket.pause(); st.writer.onDrain(() => socket.resume()); }
    };
    socket.on('data', (chunk) => feed(framer.push(chunk)));
    socket.on('end', () => feed(framer.end()));
    socket.on('error', () => socket.destroy());
    socket.on('close', () => link.sockets.delete(entry));
  }

  // --- écoute ---------------------------------------------------------------------------------------------------------
  const methods = { udp: ['bindUdp', 'unbindUdp'], tcp: ['bindTcp', 'unbindTcp'], tls: ['bindTcp', 'unbindTcp'] };
  const owner = (st, t) => `${st.id}:${t}`;
  const listeningOf = (status, t) => (t === 'udp' ? status?.udp : status?.tcp);

  function specOf(st, t) {
    const c = st.cfg;
    const base = { port: c.transports[t].port, bindAddress: c.bindAddress };
    if (t === 'udp') return { ...base, maxRequest: 16_384, ratePerIp: 10_000, recvBufferBytes: 4 * 1024 * 1024, handler: (msg, _ri, udp) => onDatagram(st, msg, udp) };
    return { ...base, handler: (socket, info) => onSocket(st, t, socket, info.clientIp), ...(t === 'tls' ? { tls: { certificate: c.certificate } } : {}) };
  }

  async function unbind(st, t) {
    const link = st.links[t];
    if (!link.bound) return;
    link.closing = true; // les connexions qui arrivent pendant la fermeture sont refusées : le port ne doit pas rester ouvert
    for (const { socket } of link.sockets) socket.destroy();
    link.sockets.clear();
    await ctx.listeners[methods[t][1]](owner(st, t)).catch(() => {});
    Object.assign(link, { bound: false, sig: null, status: null, closing: false });
  }

  async function bind(st, t) {
    const link = st.links[t];
    const certificate = t === 'tls' ? createHash('sha256').update(st.cfg.certificate.certificatePem).update(st.cfg.certificate.privateKeyPem).digest('hex') : '';
    const address = `${st.cfg.transports[t].port}|${st.cfg.bindAddress}`;
    if (link.bound && link.sig?.address !== address) await unbind(st, t);
    try {
      if (!link.bound || link.sig.certificate !== certificate) link.status = await ctx.listeners[methods[t][0]](owner(st, t), specOf(st, t)); // certificat renouvelé : à chaud
      else if (!listeningOf(link.status, t)?.listening) link.status = await ctx.listeners.retry(owner(st, t));
      link.bound = true; link.sig = { address, certificate };
      link.error = listeningOf(link.status, t)?.listening ? null : listeningOf(link.status, t)?.code ?? 'BIND_FAILED';
    } catch (e) {
      await unbind(st, t);
      link.status = null; link.error = typeof e?.code === 'string' ? e.code : 'BIND_FAILED';
    }
  }

  // --- configuration ----------------------------------------------------------------------------------------------------
  /** La rétention s'applique aussi aux messages déjà reçus : `expiresAt` est recalculé quand elle change. */
  async function applyRetention(st) {
    const days = st.cfg.retentionDays;
    if (st.retention === days) return;
    const col = db(st.id).collection('state');
    const saved = await col.findOne({ key: 'retention' });
    if (saved && saved.days !== days) await db(st.id).collection('messages').updateMany({}, [{ $set: { expiresAt: { $add: ['$receivedAt', days * DAY_MS] } } }]);
    if (saved?.days !== days) await col.updateOne({ key: 'retention' }, { $set: { days } }, { upsert: true });
    st.retention = days;
  }

  async function loadRules(st) {
    st.evaluator.replace(await db(st.id).collection('rules').find({}).toArray());
  }

  async function doApply(st, instance) {
    const { cfg, errors } = readConfig(instance.config);
    st.name = instance.name; st.cfg = cfg; st.errors = errors;
    for (const [t, link] of Object.entries(st.links)) {
      for (const e of link.sockets) if (!sourceOf(st, e.ip)) e.socket.destroy(); // source retirée de la liste
      const wanted = cfg.transports[t].enabled && !errors.includes('BIND_ADDRESS') && Number.isInteger(cfg.transports[t].port) && !(t === 'tls' && (!cfg.certificate || errors.includes('PORT_TAKEN')));
      if (wanted) await bind(st, t); else { await unbind(st, t); link.error = null; }
    }
    for (const ip of [...st.rejected.keys()]) if (sourceOf(st, ip)) st.rejected.delete(ip);
    if (!errors.includes('RETENTION')) await applyRetention(st).catch((e) => ctx.logger.warn?.({ instanceId: st.id, code: e?.code }, 'Syslog : rétention non appliquée'));
    await loadRules(st).catch(() => {});
    st.health = healthOf(st);
    return st;
  }

  /** Une seule application à la fois par instance (job et routes peuvent se croiser). */
  function apply(instance) {
    const id = String(instance.id);
    const st = servers.get(id) ?? make(id);
    servers.set(id, st);
    const next = st.chain.then(() => doApply(st, instance));
    st.chain = next.catch(() => {});
    return next;
  }

  // --- santé ----------------------------------------------------------------------------------------------------------------
  function healthOf(st) {
    const enabled = TRANSPORTS.filter((t) => st.cfg.transports[t].enabled);
    const up = enabled.filter((t) => listeningOf(st.links[t].status, t)?.listening);
    const issues = [...st.errors, ...enabled.map((t) => st.links[t].error).filter(Boolean)];
    if (!st.cfg.sources.length) issues.push('NO_SOURCES');
    const status = !up.length ? 'down' : issues.length ? 'degraded' : 'ok';
    return { status, issues: [...new Set(issues)] };
  }

  function transitions(st) {
    const flag = (name, on, up, down, payload) => {
      if (on && !st.flags.has(name)) { st.flags.add(name); emit(up, st, payload, { severity: 'critical' }); }
      else if (!on && st.flags.has(name)) { st.flags.delete(name); emit(down, st, {}, { severity: 'info', persist: true }); }
    };
    const bindIssue = TRANSPORTS.map((t) => (st.links[t].error ? `${t.toUpperCase()} ${st.links[t].error}` : null)).filter(Boolean);
    flag('bind', bindIssue.length > 0, 'bind_failed', 'bind_recovered', { issues: bindIssue });
    flag('down', st.health.status === 'down' && !bindIssue.length, 'server_down', 'server_recovered', { issues: st.health.issues });
    if (st.pendingDrops && now() - st.lastDropReport >= DROP_REPORT_MS) {
      emit('messages_dropped', st, { count: st.pendingDrops }, { severity: 'warning' });
      st.pendingDrops = 0; st.lastDropReport = now();
    }
  }

  function status(st) {
    tick(st);
    const c = st.cfg;
    return {
      instanceId: st.id, name: st.name, state: st.health.status, issues: st.health.issues, retentionDays: c?.retentionDays ?? null,
      transports: TRANSPORTS.map((t) => ({
        id: t, enabled: c?.transports[t].enabled ?? false, port: c?.transports[t].port ?? null,
        listening: !!listeningOf(st.links[t].status, t)?.listening, code: st.links[t].error,
        connections: st.links[t].sockets.size, certNotAfter: st.links[t].status?.certNotAfter ?? null,
      })),
      sources: (c?.sources ?? []).map(({ cidr, name }) => ({ cidr, name })),
      perMinute: st.rate.reduce((a, b) => a + b, 0), ...st.counters, queued: st.writer.size(),
    };
  }

  async function release(id, { forget = false } = {}) {
    const st = servers.get(String(id));
    if (!st) return;
    if (forget) servers.delete(String(id));
    live?.closeInstance(st.id);
    await st.chain;
    for (const t of TRANSPORTS) await unbind(st, t);
    await st.writer.stop({ discard: forget }); // instance supprimée : ses données viennent d'être purgées
    if (!forget) servers.delete(String(id));
  }

  return {
    init(c) {
      ctx = c;
      live = createLive({ emit: (userId, payload) => { try { ctx.realtime?.emitToUser(userId, `${MOD}.live`, payload); } catch { /* socket absent */ } } });
      return live;
    },
    ensureIndexes,
    servers,
    apply,
    release,
    async sync(instance) {
      const st = await apply(instance);
      transitions(st);
      return { status: st.health.status };
    },
    /** Plafond de messages : supprime les plus anciens au-delà. */
    async prune(instance) {
      const { cfg, errors } = readConfig(instance.config);
      if (errors.includes('MAX_MESSAGES')) return 0;
      const col = db(String(instance.id)).collection('messages');
      if (await col.countDocuments({}) <= cfg.maxMessages) return 0;
      const [limit] = await col.find({}).sort({ receivedAt: -1, _id: -1 }).skip(cfg.maxMessages).limit(1).toArray();
      return limit ? (await col.deleteMany({ receivedAt: { $lte: limit.receivedAt } })).deletedCount : 0;
    },
    async stop() {
      for (const id of [...servers.keys()]) await release(id);
      live?.closeAll();
    },
    get: (id) => servers.get(String(id)) ?? null,
    status,
    rejected: (st) => [...st.rejected.values()].reverse(),
    clearRejected: (st) => st.rejected.clear(),
    reloadRules: (id) => { const st = servers.get(String(id)); return st ? loadRules(st) : null; },
    search: (id, query) => search(db(String(id)).collection('messages'), query),
    summary: (id, range) => summarize(ctx.db.collection('messages'), id, range),
  };
}
