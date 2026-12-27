// Collecte et opérations partagées par les jobs, les routes et les outils MCP.
import { createAdapter, describe } from './providers/index.js';
import { DnsError } from './errors.js';
import { buildRrset, fqdn, noDot, parseNames } from './records.js';
import { collectDomains, nsKey } from './domains.js';
import { runDdns } from './ddns.js';
import { audit, emit, load, save, stateOf, withLock } from './state.js';

const FAIL_BEFORE_DOWN = 2;
const CONFIG_ERRORS = new Set(['AUTH', 'FORBIDDEN', 'invalid_config', 'invalid_service_account', 'invalid_provider']);
const DOMAINS_EVERY = 86_400_000;

export const adapterFor = (instance, ctx, opts = {}) => createAdapter(instance.config, ctx, { key: instance.id, ...opts });

export function collect(instance, ctx, opts = {}) {
  const st = stateOf(instance.id);
  if (st.running) return st.running;
  st.running = run(instance, ctx, st, opts).finally(() => { st.running = null; });
  return st.running;
}

async function run(instance, ctx, st, { signal, force = false } = {}) {
  const cfg = instance.config ?? {};
  const every = Math.min(Math.max(Number(cfg.pollingIntervalSec) || 300, 60), 3600) * 1000;
  if (!force && st.lastAt && Date.now() - st.lastAt < every - 1000) return { skipped: true };
  st.lastAt = Date.now();
  const prev = await load(ctx, instance.id, 'snapshot');
  let adapter;
  let zones;
  try {
    adapter = adapterFor(instance, ctx, { signal });
    zones = await adapter.listZones();
    st.failures = 0;
  } catch (e) {
    const code = e.code ?? 'error';
    st.failures++;
    const status = CONFIG_ERRORS.has(code) || st.failures >= FAIL_BEFORE_DOWN ? 'down' : 'degraded';
    return finish(instance, ctx, prev, { ...(prev ?? { zones: [], domains: [] }), ts: new Date().toISOString(), status, error: code });
  }

  let { domains = [], domainsAt = 0, domainsKey = '' } = prev ?? {};
  const key = `${zones.map((z) => z.name).join()}|${cfg.watchDomains ?? ''}|${cfg.manualExpiry ?? ''}`;
  if (force || key !== domainsKey || Date.now() - domainsAt > DOMAINS_EVERY) {
    domains = await collectDomains(ctx, cfg, adapter, zones);
    domainsAt = Date.now();
    domainsKey = key;
    await watch(instance, ctx, domains);
  }

  let ddns = null;
  const problems = [];
  if (cfg.ddnsEnabled === true) {
    try {
      ddns = await runDdns(instance, ctx, adapter);
      if (ddns.error === 'suspended' || ddns.results.some((x) => x.status === 'failed' || x.status === 'not_found')) problems.push('ddns');
    } catch (e) { problems.push('ddns'); ddns = { ts: new Date().toISOString(), ip: { ipv4: null, ipv6: null }, results: [], error: e.code ?? 'error' }; }
  }
  return finish(instance, ctx, prev, {
    ts: new Date().toISOString(), status: problems.length ? 'degraded' : 'ok', zones: zones.map((z) => ({ name: z.name, nameServers: z.nameServers })), domains, domainsAt, domainsKey, ddns,
  });
}

/** Alertes d'expiration (une fois par domaine et par échéance) et changement de serveurs de noms. */
async function watch(instance, ctx, domains) {
  const warn = Math.min(Math.max(Number(instance.config.expiryWarnDays) || 30, 1), 365);
  const memory = { ...((await load(ctx, instance.id, 'watch')) ?? {}) };
  for (const d of domains) {
    const k = d.name.replace(/\./g, '_');
    const m = { ...(memory[k] ?? {}) };
    if (d.daysLeft !== null && d.daysLeft <= warn) {
      if (m.alerted !== d.expires) { m.alerted = d.expires; emit(ctx, instance, 'domain.expiring', { domain: d.name, days: d.daysLeft, expires: d.expires }, 'warning'); }
    } else if (m.alerted && d.daysLeft !== null) { delete m.alerted; emit(ctx, instance, 'domain.renewed', { domain: d.name, expires: d.expires }); }
    if (d.nameServers.length) {
      const h = nsKey(d.nameServers);
      if (m.ns && m.ns !== h) emit(ctx, instance, 'nameservers.changed', { domain: d.name, nameServers: d.nameServers.join(', ') }, 'warning');
      m.ns = h;
    }
    memory[k] = m;
  }
  await save(ctx, instance.id, 'watch', memory);
}

async function finish(instance, ctx, prev, snap) {
  const was = prev?.status;
  if (snap.status === 'down' && was !== 'down') emit(ctx, instance, 'down', { error: snap.error }, 'warning');
  else if (snap.status !== 'down' && was === 'down') emit(ctx, instance, 'recovered', {});
  await save(ctx, instance.id, 'snapshot', snap);
  emit(ctx, instance, 'metrics', { status: snap.status, zones: snap.zones.length, domains: snap.domains.length }, 'info', false);
  return { status: snap.status, ...(snap.error ? { error: snap.error } : {}) };
}

// ── Enregistrements ───────────────────────────────────────────────────────────────────────────
export async function zoneOf(adapter, ref) {
  const name = noDot(String(ref ?? '').toLowerCase());
  const zone = (await adapter.listZones()).find((z) => z.name === name);
  if (!zone) throw new DnsError('NOT_FOUND');
  return zone;
}

export async function listRecords(adapter, ref) {
  const zone = await zoneOf(adapter, ref);
  if (adapter.provider.dynamic) return { zone: zone.name, records: [] };
  const records = await adapter.listRrsets(zone);
  return { zone: zone.name, records: records.sort((a, b) => a.name.localeCompare(b.name) || a.type.localeCompare(b.type)) };
}

/** `op` : create (refuse s'il existe) | update (doit exister) | delete. */
export async function changeRecord(instance, ctx, adapter, user, op, ref, input) {
  let target = '-';
  try {
    const zone = await zoneOf(adapter, ref);
    const type = String(input.type ?? '').toUpperCase();
    if (!adapter.provider.types.includes(type)) throw new DnsError('unsupported');
    let rr;
    if (op === 'delete') rr = { name: fqdn(input.name, zone.name), type };
    else rr = buildRrset(input, zone.name);
    target = `${zone.name}/${rr.type}:${rr.name}`.slice(0, 200);
    await withLock(instance.id, async () => {
      // DuckDNS : aucune lecture possible, seul le TXT s'écrit.
      let existing = null;
      if (!adapter.provider.dynamic) {
        existing = (await adapter.listRrsets(zone)).find((r) => r.name === rr.name && r.type === rr.type) ?? null;
        if (existing?.readOnly) throw new DnsError('read_only');
        if (op === 'create' && existing) throw new DnsError('duplicate_record');
        if (op !== 'create' && !existing) throw new DnsError('NOT_FOUND');
        if (existing && input.ttl === undefined && op !== 'delete') rr.ttl = existing.ttl || rr.ttl;
      }
      if (op === 'delete') await adapter.deleteRrset(zone, existing ?? rr);
      else await adapter.upsertRrset(zone, rr, existing);
    });
    emit(ctx, instance, 'record-changed', { op, zone: zone.name, type: rr.type, name: rr.name });
    await audit(ctx, instance, `record.${op}`, target, 'ok', user);
    return { ok: true, record: rr };
  } catch (e) {
    await audit(ctx, instance, `record.${op}`, target, e.code ?? 'error', user);
    throw e;
  }
}

export async function runDdnsNow(instance, ctx, adapter, user) {
  const r = await runDdns(instance, ctx, adapter, { force: true });
  await audit(ctx, instance, 'ddns.run', `${r.results.length} names`, r.error ?? 'ok', user);
  return r;
}

export async function status(instance, ctx) {
  const snapshot = await load(ctx, instance.id, 'snapshot');
  return { instanceId: instance.id, provider: describe(instance.config.provider), snapshot };
}

export const ddnsNames = (cfg) => parseNames(cfg.ddnsRecords);
