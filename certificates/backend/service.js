// Cycle de vie des certificats d'un émetteur : demande, émission (file par instance), renouvellement, suppression.
import { randomUUID } from 'node:crypto';
import { createAcme, DIRECTORIES, newAccountKey } from './acme.js';
import { DNS_MODULES, presentTxt } from './dns.js';
import { CertError, codeOf } from './errors.js';
import { parseNames } from './names.js';
import { certInfo, createCa, createCsr, issueLocal } from './pki.js';
import * as S from './state.js';

const DAY_MS = 86_400_000;
const RENEW_DAYS = 30;
const DEFAULT_EXPIRY_ALERT = 14;
export const KINDS = ['letsencrypt', 'internal-ca', 'selfsigned'];
export const CHALLENGES = ['dns-01', 'http-01', 'dns-manual'];

const chains = new Map(); // instanceId -> dernière émission (une à la fois par émetteur : compte, CA, quotas)
const busy = new Set(); // certificats en file ou en cours
export const forget = (iid) => chains.delete(iid);
/** Attend la fin des émissions en cours (tests, arrêt). */
export const idle = () => Promise.all([...chains.values()]);

const kindOf = (instance) => (KINDS.includes(instance.config.kind) ? instance.config.kind : 'internal-ca');
const emit = (ctx, instance, type, payload, severity = 'info') => ctx.events.emit(`certificates.${type}`, payload, { instanceId: instance.id, severity, persist: true });
const summary = (c) => ({ certId: c.certId, name: c.names[0], label: c.names[0] });

/** Vue API/MCP : aucune clé privée n'est conservée ici, et la chaîne publique a sa propre route. */
export function view(c) {
  const { certificatePem, manual, ...rest } = c;
  return { ...rest, busy: busy.has(c.certId), manualRecords: manual?.records ?? null };
}
export const list = async (ctx, instance) => (await S.listCerts(ctx, instance.id)).map(view);

export async function caCertificate(ctx, instance) {
  if (kindOf(instance) !== 'internal-ca') throw new CertError('NOT_FOUND', 404);
  return (await ensureCa(ctx, instance)).certificatePem;
}

async function ensureCa(ctx, instance) {
  let ca = await S.loadSecret(ctx, instance.id, 'ca');
  if (!ca) {
    ca = await createCa({ name: instance.config.caName || `${instance.name} CA` });
    await S.saveSecret(ctx, instance.id, 'ca', ca);
  }
  return ca;
}

async function acmeFor(ctx, instance, signal) {
  const environment = instance.config.environment === 'production' ? 'production' : 'staging';
  if (instance.config.acceptTos !== true) throw new CertError('TOS_NOT_ACCEPTED');
  const saved = await S.loadSecret(ctx, instance.id, `account-${environment}`);
  const accountKeyPem = saved?.key ?? newAccountKey();
  const acme = createAcme({ rest: ctx.connectors.rest, directoryUrl: DIRECTORIES[environment], accountKeyPem, kid: saved?.kid, signal });
  if (!saved?.kid) await S.saveSecret(ctx, instance.id, `account-${environment}`, { key: accountKeyPem, kid: await acme.register(instance.config.email) });
  return acme;
}

/** Droits du demandeur, relus au moment de l'appel : le renouvellement automatique n'agit que pour un compte toujours actif. */
async function principalOf(ctx, cert) {
  if (!cert.createdBy) return { actor: 'system', modules: DNS_MODULES };
  const user = await ctx.users?.resolve(cert.createdBy);
  if (!user?.isActive || user.role === 'viewer') throw new CertError('OWNER_UNAVAILABLE', 403);
  return { actor: cert.createdBy, userId: cert.createdBy, role: user.role, modules: user.allowedModules === '*' ? ['*'] : user.allowedModules };
}

async function challengeOf(acme, authzUrl, type) {
  const authz = await acme.authorization(authzUrl);
  if (authz.status === 'valid') return null;
  const challenge = authz.challenges.find((c) => c.type === type);
  if (!challenge) throw new CertError('CHALLENGE_UNAVAILABLE');
  return { authzUrl, challenge, domain: authz.identifier.value };
}

/** Résout les autorisations une par une : un domaine et son joker partagent le même nom TXT. */
async function authorize(ctx, cert, acme, order, signal) {
  for (const url of order.authorizations) {
    const c = await challengeOf(acme, url, cert.challenge);
    if (!c) continue;
    let cleanup;
    if (cert.challenge === 'http-01') {
      if (!ctx.acmeChallenge) throw new CertError('HTTP01_UNAVAILABLE', 503);
      await ctx.acmeChallenge.set(c.challenge.token, acme.keyAuthorization(c.challenge.token));
      cleanup = () => ctx.acmeChallenge.clear(c.challenge.token);
    } else cleanup = await presentTxt(ctx, cert.dns, await principalOf(ctx, cert), c.domain, acme.dnsValue(c.challenge.token), signal);
    try { await acme.validate(url, c.challenge.url); } finally { await cleanup(); }
  }
}

async function finalize(ctx, instance, cert, acme, orderUrl) {
  const csr = await createCsr({ names: cert.names, keyType: cert.keyType });
  return store(ctx, instance, cert, { certificatePem: await acme.finalize(orderUrl, csr.der), privateKeyPem: csr.privateKeyPem });
}

/** Range le certificat dans le coffre (les services liés sont mis à jour par le cœur) puis note l'échéance. */
async function store(ctx, instance, cert, pair) {
  const info = certInfo(pair.certificatePem);
  const input = { label: `${cert.names[0]} (${instance.name})`.slice(0, 120), ...pair, expiresAt: info.notAfter, ownerId: cert.createdBy, visibility: cert.visibility };
  let published;
  try { published = await ctx.certificates.publish({ ...input, id: cert.vaultId ?? undefined }); } catch (e) {
    // Entrée supprimée à la main dans le coffre : recréée.
    if (e.code !== 'CREDENTIAL_NOT_FOUND') throw e;
    published = await ctx.certificates.publish(input);
  }
  await S.updateCert(ctx, instance.id, cert.certId, {
    status: 'valid', error: null, attempts: 0, nextAttemptAt: null, manual: null, expiryNotified: null,
    vaultId: published.id, certificatePem: pair.certificatePem, ...info,
  });
  emit(ctx, instance, cert.vaultId ? 'renewed' : 'issued', { ...summary(cert), notAfter: info.notAfter });
}

async function produce(ctx, instance, cert, signal) {
  const kind = kindOf(instance);
  if (kind !== 'letsencrypt') {
    const ca = kind === 'internal-ca' ? await ensureCa(ctx, instance) : null;
    return store(ctx, instance, cert, await issueLocal({ names: cert.names, ca, days: cert.days, keyType: cert.keyType }));
  }
  const acme = await acmeFor(ctx, instance, signal);
  if (cert.challenge === 'dns-manual') {
    if (cert.manual) {
      for (const url of (await acme.order(cert.manual.orderUrl)).authorizations) {
        const c = await challengeOf(acme, url, 'dns-01');
        if (c) await acme.validate(url, c.challenge.url);
      }
      return finalize(ctx, instance, cert, acme, cert.manual.orderUrl);
    }
    const { url, order } = await acme.newOrder(cert.names);
    const records = [];
    for (const authzUrl of order.authorizations) {
      const c = await challengeOf(acme, authzUrl, 'dns-01');
      if (c) records.push({ name: `_acme-challenge.${c.domain}`, value: acme.dnsValue(c.challenge.token) });
    }
    if (!records.length) return finalize(ctx, instance, cert, acme, url);
    await S.updateCert(ctx, instance.id, cert.certId, { status: 'manual', error: null, manual: { orderUrl: url, records } });
    return emit(ctx, instance, 'manual_action_required', summary(cert), 'warning');
  }
  const { url, order } = await acme.newOrder(cert.names);
  await authorize(ctx, cert, acme, order, signal);
  return finalize(ctx, instance, cert, acme, url);
}

async function fail(ctx, instance, cert, e) {
  const attempts = (cert.attempts ?? 0) + 1;
  // Recul exponentiel (1 h, 2 h… 24 h) : les quotas de Let's Encrypt se comptent en échecs par heure.
  const nextAttemptAt = new Date(Date.now() + Math.min(2 ** (attempts - 1), 24) * 3_600_000).toISOString();
  const error = codeOf(e);
  // Commande manuelle refusée : elle n'est plus réutilisable, une nouvelle sera préparée.
  await S.updateCert(ctx, instance.id, cert.certId, { status: 'failed', error, attempts, nextAttemptAt, manual: null });
  ctx.logger?.warn?.({ code: error }, 'certificates: émission en échec');
  emit(ctx, instance, 'renewal_failed', { ...summary(cert), error }, 'warning');
}

/** Met une émission en file (sans l'attendre : une validation DNS peut durer plusieurs minutes). */
export function enqueue(ctx, instance, certId, { signal } = {}) {
  if (busy.has(certId)) return;
  busy.add(certId);
  const run = async () => {
    let cert = null;
    try {
      cert = await S.getCert(ctx, instance.id, certId);
      await S.updateCert(ctx, instance.id, certId, { status: 'issuing' });
      await produce(ctx, instance, cert, signal);
    } catch (e) {
      if (cert) await fail(ctx, instance, cert, e).catch((err) => ctx.logger?.error?.({ code: codeOf(err) }, 'certificates: état non enregistré'));
    } finally { busy.delete(certId); }
  };
  chains.set(instance.id, (chains.get(instance.id) ?? Promise.resolve()).then(run));
}

/** `user` : { id, role, allowedModules } du demandeur, ou null (clé API). */
export async function create(ctx, instance, input, user) {
  const kind = kindOf(instance);
  const names = parseNames(input.names, { acme: kind === 'letsencrypt' });
  const challenge = kind === 'letsencrypt' ? (input.challenge ?? 'dns-01') : null;
  if (challenge && !CHALLENGES.includes(challenge)) throw new CertError('invalid_challenge');
  if (challenge === 'http-01' && names.some((n) => n.startsWith('*.'))) throw new CertError('wildcard_needs_dns');
  let dns = null;
  if (challenge === 'dns-01') {
    if (!DNS_MODULES.includes(input.dnsModule) || !input.dnsInstanceId) throw new CertError('dns_provider_required');
    dns = { moduleId: input.dnsModule, instanceId: String(input.dnsInstanceId) };
    // Le demandeur doit voir ce compte DNS : refus immédiat plutôt qu'à l'émission.
    const r = await ctx.mcp?.callTool(dns.moduleId === 'cloudflare' ? 'cloudflare_list_zones' : 'domain_dns_list_zones', { instanceId: dns.instanceId },
      user ? { actor: user.id, userId: user.id, role: user.role, modules: user.allowedModules === '*' ? ['*'] : user.allowedModules } : { actor: 'system', modules: DNS_MODULES });
    if (!r?.found || r.isError) throw new CertError('dns_provider_unavailable');
  }
  const max = kind === 'internal-ca' ? 397 : 825;
  const cert = {
    certId: randomUUID(), names, challenge, dns, keyType: input.keyType === 'rsa' ? 'rsa' : 'ec',
    days: Math.min(Math.max(Number(input.days) || Number(instance.config.validityDays) || 397, 1), max),
    autoRenew: input.autoRenew !== false, visibility: input.visibility === 'private' ? 'private' : 'shared',
    status: 'pending', error: null, attempts: 0, vaultId: null, notAfter: null, createdBy: user?.id ?? null, createdAt: new Date(),
  };
  await S.insertCert(ctx, instance.id, cert);
  enqueue(ctx, instance, cert.certId);
  return view(cert);
}

/** Renouvellement demandé à la main (ignore le recul). */
export async function renew(ctx, instance, certId) {
  await S.getCert(ctx, instance.id, certId);
  if (!busy.has(certId)) await S.updateCert(ctx, instance.id, certId, { manual: null, attempts: 0, nextAttemptAt: null });
  enqueue(ctx, instance, certId);
  return { ok: true };
}

/** DNS manuel : les TXT sont en place, la validation peut être demandée. */
export async function validateManual(ctx, instance, certId) {
  const cert = await S.getCert(ctx, instance.id, certId);
  if (!cert.manual) throw new CertError('no_pending_validation', 409);
  enqueue(ctx, instance, certId);
  return { ok: true };
}

export async function setAutoRenew(ctx, instance, certId, autoRenew) {
  await S.getCert(ctx, instance.id, certId);
  await S.updateCert(ctx, instance.id, certId, { autoRenew: autoRenew === true });
  return { ok: true };
}

/** Refusé (409) tant qu'un service utilise le certificat. */
export async function remove(ctx, instance, certId) {
  const cert = await S.getCert(ctx, instance.id, certId);
  if (busy.has(certId)) throw new CertError('busy', 409);
  if (cert.vaultId) {
    try { await ctx.certificates.remove(cert.vaultId); } catch (e) {
      if (e.code !== 'CREDENTIAL_NOT_FOUND') throw new CertError(e.code === 'CREDENTIAL_IN_USE' ? 'CREDENTIAL_IN_USE' : 'error', e.statusCode ?? 500);
    }
  }
  await S.deleteCert(ctx, instance.id, certId);
  return { ok: true };
}

const renewAt = (cert) => {
  const end = Date.parse(cert.notAfter);
  // Certificats courts : au dernier tiers de leur durée plutôt que 30 jours avant.
  return end - Math.min(RENEW_DAYS * DAY_MS, (end - Date.parse(cert.notBefore)) / 3);
};

/** Passage périodique : renouvelle ce qui doit l'être, reprend les échecs, signale les échéances proches. */
export async function sweep(ctx, instance, { signal, now = Date.now() } = {}) {
  const warnDays = Number(await ctx.getInstanceAlertThreshold(instance.id, 'certificates.cert_expiring')) || DEFAULT_EXPIRY_ALERT;
  let degraded = false;
  for (const cert of await S.listCerts(ctx, instance.id)) {
    const left = cert.notAfter ? (Date.parse(cert.notAfter) - now) / DAY_MS : null;
    if (left !== null && left <= warnDays) {
      degraded = true;
      if (cert.expiryNotified !== cert.notAfter) {
        await S.updateCert(ctx, instance.id, cert.certId, { expiryNotified: cert.notAfter });
        emit(ctx, instance, 'cert_expiring', { ...summary(cert), days: Math.floor(left) }, 'warning');
      }
    }
    if (cert.status === 'failed') degraded = true;
    if (busy.has(cert.certId) || (cert.nextAttemptAt && Date.parse(cert.nextAttemptAt) > now)) continue;
    // `pending`/`issuing` hors file : émission interrompue par un redémarrage.
    const interrupted = cert.status === 'pending' || cert.status === 'issuing';
    const due = cert.autoRenew && ((cert.status === 'failed') || (cert.status === 'valid' && renewAt(cert) <= now));
    if (interrupted || due) enqueue(ctx, instance, cert.certId, { signal });
  }
  return { status: degraded ? 'degraded' : 'ok' };
}
