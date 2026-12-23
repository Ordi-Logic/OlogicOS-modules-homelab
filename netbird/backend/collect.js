// Collecte : pairs, passerelles (routeurs de réseaux), clés de configuration. Serveur injoignable = résultat, jamais d'exception.
import { createClient } from './client.js';
import { stateOf, persistSnapshot } from './state.js';

const FAIL_BEFORE_DOWN = 2;
const EXPIRY_WARN_MS = 7 * 86_400_000;
const MAX_PEERS = 2000;
const CONFIG_ERRORS = new Set(['AUTH', 'FORBIDDEN', 'invalid_url']);
const soft = (p) => p.then((v) => ({ ok: true, v: Array.isArray(v) ? v : [] }), (e) => ({ ok: false, code: e.code ?? 'error' }));
const names = (v) => String(v ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

export const pickPeer = (p) => ({
  id: String(p.id), name: String(p.name ?? p.hostname ?? p.id), ip: p.ip ?? null, connected: p.connected === true, lastSeen: p.last_seen ?? null, os: p.os ?? null,
  version: p.version ?? null, dnsLabel: p.dns_label ?? null, groups: (p.groups ?? []).map((g) => ({ id: g.id, name: g.name })), approvalRequired: p.approval_required === true,
});

export function collect(instance, ctx) {
  const st = stateOf(instance.id);
  st.running ??= run(instance, ctx, st).finally(() => { st.running = null; });
  return st.running;
}

async function run(instance, ctx, st) {
  const cfg = instance.config ?? {};
  // Serveur à déployer : rien à collecter tant que le jeton n'existe pas (ni alerte « injoignable »).
  if (cfg.mode === 'deploy' && !cfg.apiToken) return { status: 'unknown', skipped: true };
  let api;
  let peers;
  try {
    api = createClient(cfg, ctx);
    peers = await api.get('peers');
    if (!Array.isArray(peers)) throw Object.assign(new Error('PROTOCOL'), { code: 'PROTOCOL' });
  } catch (e) {
    const code = e.code ?? 'error';
    st.failures++;
    return finish(instance, ctx, st, CONFIG_ERRORS.has(code) || st.failures >= FAIL_BEFORE_DOWN ? 'down' : 'degraded', code, null);
  }
  st.failures = 0;
  const [routersR, keysR, policiesR] = await Promise.all([soft(api.get('networks/routers')), soft(api.get('setup-keys')), soft(api.get('policies'))]);
  const unavailable = Object.entries({ routers: routersR, 'setup-keys': keysR, policies: policiesR }).filter(([, r]) => !r.ok).map(([section, r]) => ({ section, code: r.code }));
  const list = peers.slice(0, MAX_PEERS).map(pickPeer);
  const byId = new Map(list.map((p) => [p.id, p]));
  const routerPeers = new Set();
  for (const r of routersR.ok ? routersR.v : []) {
    if (r.enabled === false) continue;
    if (r.peer) routerPeers.add(r.peer);
    for (const g of r.peer_groups ?? []) for (const p of list) if (p.groups.some((x) => x.id === g)) routerPeers.add(p.id);
  }
  const gateways = [...routerPeers].map((id) => byId.get(id)).filter(Boolean).map((p) => ({ id: p.id, name: p.name, connected: p.connected }));
  const keys = (keysR.ok ? keysR.v : []).map((k) => ({ id: k.id, name: k.name, type: k.type, state: k.state, expires: k.expires ?? null, valid: k.valid === true }));
  // Politique « All ↔ All » créée par NetBird : signalée, jamais modifiée.
  const openPolicy = policiesR.ok && policiesR.v.some((p) => p.enabled && (p.rules ?? []).some((r) => r.enabled && r.action === 'accept'
    && [r.sources, r.destinations].every((side) => (side ?? []).some((g) => (g?.name ?? g) === 'All'))));
  const offlineGateways = gateways.filter((g) => !g.connected).length;
  const snap = {
    ts: new Date().toISOString(), status: unavailable.length || offlineGateways ? 'degraded' : 'ok', serverUrl: api.baseUrl, peers: list, gateways, setupKeys: keys, openPolicy,
    counts: { peers: list.length, online: list.filter((p) => p.connected).length, gateways: gateways.length, gatewaysOffline: offlineGateways, pending: list.filter((p) => p.approvalRequired).length },
    unavailable,
  };
  transitions(snap, ctx, instance, st);
  return finish(instance, ctx, st, snap.status, null, snap);
}

function transitions(snap, ctx, instance, st) {
  const emit = (type, payload, severity) => ctx.events.emit(type, payload, { instanceId: instance.id, severity, persist: true });
  const watched = names(instance.config?.watchPeers);
  const isWatched = (p) => watched.includes('*') || watched.includes(p.name.toLowerCase()) || p.groups.some((g) => watched.includes(String(g.name).toLowerCase()));
  const gatewayIds = new Set(snap.gateways.map((g) => g.id));
  for (const g of snap.gateways) {
    const prev = st.routers.get(g.id);
    if (!g.connected && prev !== false) emit('netbird.gateway.offline', { peer: g.name }, 'warning');
    else if (g.connected && prev === false) emit('netbird.gateway.online', { peer: g.name }, 'info');
    st.routers.set(g.id, g.connected);
  }
  for (const p of snap.peers) {
    if (isWatched(p) && !gatewayIds.has(p.id)) {
      const prev = st.peers.get(p.id);
      if (!p.connected && prev === true) emit('netbird.peer.offline', { peer: p.name }, 'warning');
      else if (p.connected && prev === false) emit('netbird.peer.online', { peer: p.name }, 'info');
      st.peers.set(p.id, p.connected);
    }
    // Première collecte : on apprend les pairs existants sans les annoncer.
    if (st.known && !st.known.has(p.id)) emit('netbird.peer.added', { peer: p.name }, 'info');
    if (p.approvalRequired && !st.pending.has(p.id)) emit('netbird.peer.approval-required', { peer: p.name }, 'warning');
  }
  st.known = new Set(snap.peers.map((p) => p.id));
  st.pending = new Set(snap.peers.filter((p) => p.approvalRequired).map((p) => p.id));
  const soon = (iso) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) && t > Date.now() && t - Date.now() < EXPIRY_WARN_MS; };
  // Clés réutilisables seulement : les clés à usage unique de l'enrôlement expirent volontairement en 24 h.
  const expiring = snap.setupKeys.filter((k) => k.valid && k.type === 'reusable' && soon(k.expires));
  for (const k of expiring) if (!st.keys.has(k.id)) emit('netbird.setup-key.expiring', { key: k.name, expires: k.expires }, 'warning');
  st.keys = new Set(expiring.map((k) => k.id));
  const exp = instance.config?.tokenExpiresAt;
  const t = Date.parse(exp ?? '');
  if (Number.isFinite(t) && t - Date.now() < EXPIRY_WARN_MS) {
    if (!st.expiryAlerted) { st.expiryAlerted = true; emit('netbird.token.expiring', { expiresOn: exp }, 'warning'); }
  } else if (st.expiryAlerted) { st.expiryAlerted = false; emit('netbird.token.recovered', {}, 'info'); }
}

async function finish(instance, ctx, st, status, error, snap) {
  if (status === 'down' && st.prevStatus !== 'down') ctx.events.emit('netbird.down', { error }, { instanceId: instance.id, severity: 'warning', persist: true });
  else if (status !== 'down' && st.prevStatus === 'down') ctx.events.emit('netbird.recovered', {}, { instanceId: instance.id, severity: 'info', persist: true });
  st.prevStatus = status;
  const snapshot = snap ?? { ...(st.snapshot ?? {}), ts: new Date().toISOString(), status, error };
  st.snapshot = snapshot;
  await persistSnapshot(ctx, instance.id, snapshot);
  ctx.events.emit('netbird.metrics', snap ? { status, ...snap.counts } : { status, error }, { instanceId: instance.id, severity: 'info', persist: false });
  return { status, error: error ?? undefined };
}
