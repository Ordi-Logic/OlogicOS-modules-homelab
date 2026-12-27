// DNS dynamique. Fournisseurs à zones : lit puis modifie les A/AAAA existants qui diffèrent (jamais de création).
// DynDNS/DuckDNS : envoie seulement si l'IP ou la configuration a changé ; un refus « fatal » suspend les envois
// jusqu'à correction de la configuration (ou exécution forcée).
import { parseNames, zoneFor } from './records.js';
import { lookupPublicIp } from './ip.js';
import { digest } from './sign.js';
import { emit, load, save, stateOf, withLock } from './state.js';

const RETRY_MS = 30 * 60_000;
const fingerprint = (cfg) => digest(JSON.stringify([cfg.provider, cfg.ddnsRecords, cfg.ddnsIpv6, cfg.dyndnsUser, cfg.dyndnsKey, cfg.duckdnsToken]));

async function dynamic(instance, ctx, adapter, ip, { dryRun, force }) {
  const cfg = instance.config;
  const names = (await adapter.listZones()).map((z) => z.name);
  if (!names.length) return { results: [], error: 'no_records' };
  const fp = fingerprint(cfg);
  const prev = await load(ctx, instance.id, 'dynamic');
  const same = prev?.fp === fp;
  const changed = !same || prev.ipv4 !== ip.ipv4 || prev.ipv6 !== ip.ipv6;
  if (dryRun) return { results: names.map((name) => ({ name, status: changed ? 'would_update' : 'unchanged', ip: ip.ipv4 ?? ip.ipv6 })) };
  if (same && !force) {
    if (prev.suspended) return { results: prev.results, error: 'suspended' };
    if (prev.retryAt && Date.now() < prev.retryAt) return { results: prev.results, error: 'retry_later' };
    if (!changed && !prev.retryAt) return { results: names.map((name) => ({ name, status: 'unchanged', ip: ip.ipv4 ?? ip.ipv6 })) };
  }
  let results;
  try { results = (await adapter.updateDynamic(ip)).map((r) => ({ ...r, type: r.type ?? '*', ip: ip.ipv4 ?? ip.ipv6 })); }
  catch (e) { results = names.map((name) => ({ name, type: '*', status: 'failed', code: e.code ?? 'error' })); }
  const failed = results.some((r) => r.status === 'failed');
  await save(ctx, instance.id, 'dynamic', {
    fp, ipv4: ip.ipv4, ipv6: ip.ipv6, results, suspended: results.some((r) => r.fatal), retryAt: failed && !results.some((r) => r.fatal) ? Date.now() + RETRY_MS : null,
  });
  return { results };
}

async function zoned(instance, ctx, adapter, ip, { dryRun }) {
  const cfg = instance.config;
  const names = parseNames(cfg.ddnsRecords);
  if (!names.length) return { results: [], error: 'no_records' };
  const zones = await adapter.listZones();
  const wanted = [['A', ip.ipv4], ...(cfg.ddnsIpv6 === true ? [['AAAA', ip.ipv6]] : [])];
  const results = [];
  const sets = new Map();
  for (const name of names) {
    const zone = zoneFor(zones, name);
    if (!zone) { results.push({ name, type: '*', status: 'not_found' }); continue; }
    for (const [type, value] of wanted) {
      if (!value) { results.push({ name, type, status: 'ip_unavailable' }); continue; }
      try {
        if (!sets.has(zone.id)) sets.set(zone.id, await adapter.listRrsets(zone));
        const rr = sets.get(zone.id).find((r) => r.name === name && r.type === type);
        if (!rr) { results.push({ name, type, status: 'not_found' }); continue; }
        if (rr.readOnly) { results.push({ name, type, status: 'failed', code: 'read_only' }); continue; }
        if (rr.values.length > 1) { results.push({ name, type, status: 'failed', code: 'multiple_values' }); continue; }
        const from = rr.values[0];
        if (from === value) { results.push({ name, type, status: 'unchanged', ip: value }); continue; }
        if (dryRun) { results.push({ name, type, status: 'would_update', from, ip: value }); continue; }
        await withLock(instance.id, () => adapter.upsertRrset(zone, { name, type, ttl: rr.ttl || 300, values: [value], ...(rr.proxied === undefined ? {} : { proxied: rr.proxied }) }, rr));
        results.push({ name, type, status: 'updated', from, ip: value });
      } catch (e) { results.push({ name, type, status: 'failed', code: e.code ?? 'error' }); }
    }
  }
  return { results };
}

async function events(instance, ctx, results) {
  const failing = new Set((await load(ctx, instance.id, 'ddnsFailed')) ?? []);
  const before = failing.size;
  let touched = false;
  for (const x of results) {
    const k = `${x.name}/${x.type}`;
    if (x.status === 'failed' || x.status === 'not_found') {
      if (!failing.has(k)) { failing.add(k); touched = true; emit(ctx, instance, 'ddns.failed', { name: x.name, type: x.type, code: x.code ?? x.status }, 'warning'); }
      continue;
    }
    if (failing.delete(k)) { touched = true; emit(ctx, instance, 'ddns.recovered', { name: x.name, type: x.type }); }
    if (x.status === 'updated') emit(ctx, instance, 'ddns.updated', { name: x.name, type: x.type, ip: x.ip });
  }
  if (touched || failing.size !== before) await save(ctx, instance.id, 'ddnsFailed', [...failing]);
}

/** `dryRun` : compare sans écrire. `force` : ignore la suspension et la mémoire de la dernière IP. */
export function runDdns(instance, ctx, adapter, { dryRun = false, force = false } = {}) {
  const st = stateOf(instance.id);
  if (st.ddnsRun) return st.ddnsRun;
  st.ddnsRun = (async () => {
    const ip = await lookupPublicIp(ctx, { ipv6: instance.config.ddnsIpv6 === true });
    if (instance.config.ddnsIpv6 !== true) ip.ipv6 = null;
    const r = !ip.ipv4 && !ip.ipv6
      ? { results: [], error: 'ip_unavailable' }
      : await (adapter.provider.dynamic ? dynamic : zoned)(instance, ctx, adapter, ip, { dryRun, force });
    const out = { ts: new Date().toISOString(), ip, results: r.results, error: r.error ?? null };
    if (!dryRun) {
      if (!r.error) await events(instance, ctx, r.results);
      await save(ctx, instance.id, 'ddns', out);
    }
    return out;
  })().finally(() => { st.ddnsRun = null; });
  return st.ddnsRun;
}
