// ctx.instance est résolu et autorisé par le cœur (secrets déchiffrés, jamais renvoyés).
// Les erreurs exposées sont des codes (500 car. max côté cœur) : aucun secret dans les messages.
import { createClient } from './client.js';
import { collect } from './collect.js';
import { stateOf, loadLatest, audit } from './state.js';
import * as A from './actions.js';
import * as F from './firmware.js';
import { refreshCapabilities, capsOf, requirePlugin } from './plugins.js';
import * as Acme from './acme.js';
import * as Haproxy from './haproxy.js';
import * as Nginx from './nginx.js';

const api = (ctx) => createClient(ctx.instance.config, ctx, { signal: ctx.signal });
const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code ?? 'error'); } };

export const getSystemStatus = (_args, ctx) => guard(async () => {
  const st = stateOf(ctx.instance.id);
  if (!st.snapshot || Date.now() - st.lastAt > 60_000) await collect(ctx.instance, ctx, { signal: ctx.signal, force: true });
  const s = (await loadLatest(ctx, ctx.instance.id)) ?? {};
  const { interfaces = [], ...rest } = s;
  return { instanceId: ctx.instance.id, name: ctx.instance.name, ...rest, interfaces: interfaces.map(({ id, descr, status, ipv4, ipv6, rxBps, txBps, errIn, errOut, drops }) => ({ id, descr, status, ipv4, ipv6, rxBps, txBps, errIn, errOut, drops })) };
});

export const listFirewallRules = (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, ...(await A.listRules(api(ctx), { search: args.search, limit: Math.min(Number(args.limit) || 100, 200) })) }));

export const listDhcpLeases = (_args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, leases: await A.listLeases(api(ctx)) }));

export const toggleFirewallRule = (args, ctx) => guard(async () => {
  const c = api(ctx);
  const r = await A.toggleRule(c, args.uuid, args.enabled);
  const { applied } = await A.applyRules(c);
  await audit(ctx, ctx.instance, 'mcp.rule.toggle', args.uuid, args.enabled ? 'enabled' : 'disabled');
  return { instanceId: ctx.instance.id, uuid: r.uuid, enabled: r.enabled, applied };
});

export const listPortForwards = (args, ctx) => guard(async () => {
  const r = await A.listPortForwards(api(ctx), args);
  return { instanceId: ctx.instance.id, rows: r.rows };
});

export const togglePortForward = (args, ctx) => guard(async () => {
  const c = api(ctx);
  const r = await A.togglePortForward(c, args.uuid, args.enabled);
  const { applied } = await A.applyPortForwards(c);
  await audit(ctx, ctx.instance, 'mcp.nat.toggle', args.uuid, args.enabled ? 'enabled' : 'disabled');
  return { instanceId: ctx.instance.id, uuid: r.uuid, enabled: r.enabled, applied };
});

export const manageService = (args, ctx) => guard(async () => {
  const r = await A.serviceAction(api(ctx), args.service, args.action);
  await audit(ctx, ctx.instance, `mcp.service.${args.action}`, args.service, 'ok');
  return { instanceId: ctx.instance.id, ...r };
});

/** Version, mises à jour disponibles (paquets) et état de l'opération firmware en cours. Lecture seule, sans journal. */
export const getUpdateStatus = (_args, ctx) => guard(async () => {
  const c = api(ctx);
  const [status, operation] = await Promise.all([F.getStatus(c), F.getProgress(c)]);
  F.syncSnapshot(stateOf(ctx.instance.id), status);
  return { instanceId: ctx.instance.id, name: ctx.instance.name, ...status, operation };
});

export const checkForUpdates = (_args, ctx) => guard(async () => {
  const r = await F.startCheck(api(ctx));
  stateOf(ctx.instance.id).slow = null;
  await audit(ctx, ctx.instance, 'mcp.firmware.check', '', 'started');
  return { instanceId: ctx.instance.id, ...r };
});

// Test à blanc avant approbation : dernier firmware collecté, sans interroger le pare-feu. `slow` est nul dès qu'une vérification
// ou une lecture plus récente contredit le snapshot.
export const installUpdatesPrecheck = (_args, ctx) => {
  const { snapshot, slow } = stateOf(ctx.instance.id);
  return slow && Date.now() - slow.at < 15 * 60_000 && !snapshot?.error && snapshot?.system?.firmware?.state === 'up_to_date'
    ? { nothingToDo: true, message: 'The firewall was up to date at the last collection.' } : null;
};

export const installUpdates = (_args, ctx) => guard(async () => {
  let res; let error;
  try { res = await F.startUpdate(api(ctx)); } catch (e) { error = e.code ?? 'error'; }
  await audit(ctx, ctx.instance, 'mcp.firmware.update', '', error ?? 'started');
  if (error === 'NO_UPDATES') return { instanceId: ctx.instance.id, status: 'nothing_to_do', message: 'The firewall has no update to install.' };
  if (error) throw new Error(error);
  stateOf(ctx.instance.id).slow = null;
  return { instanceId: ctx.instance.id, ...res };
});

/** Faits de topologie (factsVersion 1) : le pare-feu (MAC/IP de ses interfaces) et sa table ARP. Lecture seule. */
export const getTopologyFacts = (_a, ctx) => guard(async () => {
  const st = stateOf(ctx.instance.id);
  if (!st.snapshot || Date.now() - st.lastAt > 60_000) await collect(ctx.instance, ctx, { signal: ctx.signal, force: true });
  const s = (await loadLatest(ctx, ctx.instance.id)) ?? {};
  let arp = [];
  try { arp = (await A.listArp(api(ctx))).filter((a) => a.ip && a.mac).slice(0, 2000).map((a) => ({ ip: a.ip, mac: a.mac, iface: a.interface })); } catch { /* ARP indisponible */ }
  const ifs = (s.interfaces ?? []).filter((i) => i.mac);
  return {
    factsVersion: 1, priority: 60, ts: Date.now(),
    devices: [{ key: 'self', role: 'gateway', name: ctx.instance.name, macs: ifs.map((i) => i.mac), ips: ifs.flatMap((i) => i.ipv4 ?? []).map((x) => String(x).split('/')[0]), status: s.status === 'down' ? 'down' : s.status === 'degraded' ? 'degraded' : 'up' }],
    ports: ifs.map((i) => ({ deviceKey: 'self', name: i.device ?? i.id, status: i.status, rxBps: i.rxBps ?? null, txBps: i.txBps ?? null, learnedMacs: [] })),
    arp,
  };
});

const soft = (p) => p.then((v) => v, (e) => ({ error: e.code ?? 'error' })); // une section en échec n'abat pas le rapport

/** Plugins détectés, certificats ACME (jours restants), frontends/backends HAProxy et Nginx. Lecture seule. */
export const getProxyAndSslStatus = (_args, ctx) => guard(async () => {
  const c = api(ctx); const st = stateOf(ctx.instance.id);
  await refreshCapabilities(c, st);
  const caps = capsOf(st);
  const [acme, hpStatus, hpFront, hpBack, hpSrv, ngStatus, ngSrv, ngUp] = await Promise.all([
    caps.acme ? soft(Acme.listCertificates(c)) : null,
    caps.haproxy ? soft(Haproxy.getStatus(c)) : null, caps.haproxy ? soft(Haproxy.listFrontends(c)) : null,
    caps.haproxy ? soft(Haproxy.listBackends(c)) : null, caps.haproxy ? soft(Haproxy.listServers(c)) : null,
    caps.nginx ? soft(Nginx.getStatus(c)) : null, caps.nginx ? soft(Nginx.listHttpServers(c)) : null, caps.nginx ? soft(Nginx.listUpstreams(c)) : null,
  ]);
  const plugins = { 'os-haproxy': caps.haproxy, 'os-nginx': caps.nginx, 'os-acme-client': caps.acme };
  return {
    instanceId: ctx.instance.id, plugins,
    ...(caps.acme ? { acme: { certificates: Array.isArray(acme) ? acme.map(({ uuid, commonName, altNames, ca, challenge, status, enabled, daysLeft, expiresAt, estimated }) => ({ uuid, commonName, altNames, ca, challenge, status, enabled, daysLeft, expiresAt, expiryEstimated: estimated })) : acme } } : {}),
    ...(caps.haproxy ? { haproxy: { status: hpStatus, frontends: hpFront, backends: hpBack, servers: hpSrv } } : {}),
    ...(caps.nginx ? { nginx: { status: ngStatus, servers: ngSrv, upstreams: ngUp } } : {}),
  };
});

export const acmeRenewCertificate = (args, ctx) => guard(async () => {
  requirePlugin(stateOf(ctx.instance.id), 'acme');
  const c = api(ctx);
  const uuid = await Acme.resolveCertificate(c, args);
  await Acme.renewCertificate(c, uuid);
  await audit(ctx, ctx.instance, 'mcp.acme.renew', uuid, 'started');
  return { instanceId: ctx.instance.id, uuid, started: true };
});

/** Active/désactive (ou passe en backup/disabled) un real server HAProxy, puis applique via configtest + reconfigure. */
export const haproxyToggleServer = (args, ctx) => guard(async () => {
  requirePlugin(stateOf(ctx.instance.id), 'haproxy');
  const c = api(ctx);
  if (args.mode) await Haproxy.setServer(c, args.serverUuid, { mode: args.mode, enabled: args.enabled });
  else await Haproxy.toggle(c, 'Server', args.serverUuid, args.enabled);
  let applied = false; let error;
  try { applied = (await Haproxy.applyHaproxy(c)).applied; } catch (e) { error = e.code ?? 'error'; } // config modifiée mais non appliquée : on le dit
  await audit(ctx, ctx.instance, 'mcp.haproxy.server.toggle', args.serverUuid, error ?? (args.enabled ? 'enabled' : 'disabled'));
  return { instanceId: ctx.instance.id, uuid: args.serverUuid, enabled: args.enabled, ...(args.mode ? { mode: args.mode } : {}), applied, ...(error ? { error } : {}) };
});

/** Publie un service web HAProxy : Real Server + Backend + ACL Host + règle sur un frontend existant, configtest puis reconfigure (rollback si échec). */
export const haproxyPublishService = (args, ctx) => guard(async () => {
  requirePlugin(stateOf(ctx.instance.id), 'haproxy');
  let res; let error;
  try { res = await Haproxy.publishService(api(ctx), args); } catch (e) { error = e.code ?? 'error'; }
  await audit(ctx, ctx.instance, 'mcp.haproxy.publish', String(args.domain ?? '').slice(0, 100), error ?? 'applied');
  if (error) throw new Error(error);
  return { instanceId: ctx.instance.id, ...res };
});

/** Crée la demande de certificat ACME puis lance l'émission initiale (peut échouer côté CA sans perdre la demande). */
export const acmeCreateCertificate = (args, ctx) => guard(async () => {
  requirePlugin(stateOf(ctx.instance.id), 'acme');
  const { accountUuid, validationUuid, restartActionUuids, ...rest } = args;
  let res; let error;
  try {
    res = await Acme.createCertificate(api(ctx), { ...rest, account: accountUuid, validationMethod: validationUuid, ...(restartActionUuids ? { restartActions: restartActionUuids } : {}) });
  } catch (e) { error = e.code ?? 'error'; }
  await audit(ctx, ctx.instance, 'mcp.acme.create', String(args.commonName ?? '').slice(0, 100), error ?? (res.started ? 'started' : 'created'));
  if (error) throw new Error(error);
  return { instanceId: ctx.instance.id, ...res };
});

/** Crée ou met à jour (idempotent) HTTP Server + Upstream + Location Nginx pour un domaine, puis recharge et vérifie le démon. */
export const nginxUpsertServer = (args, ctx) => guard(async () => {
  requirePlugin(stateOf(ctx.instance.id), 'nginx');
  let res; let error;
  try { res = await Nginx.upsertServer(api(ctx), args); } catch (e) { error = e.code ?? 'error'; }
  await audit(ctx, ctx.instance, 'mcp.nginx.upsert', String(args.domain ?? '').slice(0, 100), error ?? 'applied');
  if (error) throw new Error(error);
  return { instanceId: ctx.instance.id, ...res };
});

/** Faits de sécurité (securityFacts v1) lus par le module Bouclier. Lecture seule. Une section illisible fait échouer la source : un pare-feu non lu n'est pas un pare-feu sain. */
export const getSecurityFacts = (_a, ctx) => guard(async () => {
  const c = api(ctx); const st = stateOf(ctx.instance.id);
  await refreshCapabilities(c, st);
  const [rules, firmware, certs] = await Promise.all([
    A.listRules(c, { limit: 500 }), F.getStatus(c), capsOf(st).acme ? Acme.listCertificates(c) : [],
  ]);
  const snap = (await loadLatest(ctx, ctx.instance.id)) ?? {};
  const ips = (snap.interfaces ?? []).flatMap((i) => i.ipv4 ?? []).map((x) => String(x).split('/')[0]);
  const weaknesses = []; const entries = [];
  if (firmware.updates > 0) weaknesses.push({ kind: 'updates.pending', host: 'self', data: { count: firmware.updates } });
  for (const cert of certs) {
    if (cert.enabled && cert.daysLeft !== null && cert.daysLeft <= 30) weaknesses.push({ kind: 'cert.expiring', host: 'self', data: { daysLeft: cert.daysLeft, name: cert.commonName }, ref: { uuid: cert.uuid } });
  }
  const onWan = (i) => String(i ?? '').toLowerCase().split(',').includes('wan');
  const isIp = (v) => /^\d{1,3}(\.\d{1,3}){3}$/.test(v);
  // 0 = tous les ports, -1 = alias ou plage
  const portOf = (raw) => (raw === '' ? 0 : /^\d{1,5}$/.test(raw) ? Number(raw) : -1);
  // Règles « laisser passer depuis n'importe où » sur le WAN.
  const open = rules.rows.filter((r) => r.enabled && r.action === 'pass' && r.direction !== 'out' && r.sourceNet === 'any' && onWan(r.interface));
  // Redirections de ports ouvertes à toute source. Illisibles (OPNsense < 26.1 ou droit d'API absent) : on le DIT, on ne conclut pas « aucune ».
  const blind = []; const covered = new Set();
  let forwards = [];
  try { forwards = (await A.listPortForwards(c)).rows; } catch (e) {
    if (e.code !== 'NOT_FOUND' && e.code !== 'AUTH') throw e;
    blind.push('port-forwards');
  }
  for (const f of forwards) {
    // « tout sauf X » reste ouvert à Internet ; « sauf tout » ne laisse rien passer.
    const anySource = f.sourceNet === 'any' ? !f.sourceNot : f.sourceNot;
    if (!f.enabled || f.noRdr || !f.target || !anySource || !onWan(f.interface)) continue;
    const external = String(f.destinationPort);
    const local = portOf(String(f.localPort || external));
    const match = open.filter((r) => r.destinationNet === f.target && (String(r.destinationPort) === '' || portOf(String(r.destinationPort)) === local));
    for (const r of match) covered.add(r.uuid); // la redirection porte le constat : pas de doublon avec sa règle de filtrage
    // `pass` et `rule` ouvrent le passage d'eux-mêmes ; en manuel, il faut une règle de filtrage, que l'API ne montre pas toujours.
    const filter = f.pass === 'pass' || f.pass === 'rule' ? 'auto' : match.length ? 'matched' : 'unverified';
    weaknesses.push({ kind: 'nat.port-forward', host: 'self', data: { port: local, ports: external || '*', target: f.target, localPort: String(f.localPort || external) || '*', description: f.description, filter }, ref: { uuid: f.uuid } });
    if (isIp(f.target)) entries.push({ type: 'wan-rule', nat: true, confirmed: filter !== 'unverified', rule: f.uuid, ip: f.target, port: local > 0 ? local : null });
  }
  for (const r of open) {
    if (covered.has(r.uuid)) continue;
    const raw = String(r.destinationPort ?? '');
    const port = portOf(raw);
    weaknesses.push({ kind: 'firewall.open-inbound', host: 'self', data: { port, ports: raw, destination: r.destinationNet, description: r.description }, ref: { uuid: r.uuid } });
    if (isIp(r.destinationNet)) entries.push({ type: 'wan-rule', rule: r.uuid, ip: r.destinationNet, port: port > 0 ? port : null });
  }
  return { factsVersion: 1, ts: Date.now(), hosts: [{ key: 'self', name: ctx.instance.name, ips }], entries, weaknesses, blind };
});
