// Module certificates chargé par le loader réel : CA interne, coffre, renouvellement, puis ACME contre une fausse autorité.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify, X509Certificate, createPrivateKey } from 'node:crypto';
import * as x509 from '@peculiar/x509';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';
import { timings as acmeTimings } from '../backend/acme.js';
import { timings as dnsTimings } from '../backend/dns.js';
import { parseNames } from '../backend/names.js';
import { createCa, issueLocal } from '../backend/pki.js';
import * as S from '../backend/service.js';

acmeTimings.pollMs = 0;
Object.assign(dnsTimings, { waitMs: 50, intervalMs: 0, settleMs: 0 });
const TOKEN = 'cloudflare-secret-token-0123456789';
const cleanups = [];
afterEach(async () => { await S.idle(); while (cleanups.length) await cleanups.pop()(); });

function fakeDb() {
  const cols = new Map();
  const match = (d, f) => Object.entries(f).every(([k, v]) => d[k] === v);
  const make = () => {
    const rows = [];
    return {
      rows, createIndex: async () => 'ok',
      find: (f = {}, o = {}) => { let r = rows.filter((d) => match(d, f)); if (o.limit) r = r.slice(0, o.limit); return { toArray: async () => r.map((x) => structuredClone(x)) }; },
      findOne: async (f) => { const r = rows.find((d) => match(d, f)); return r ? structuredClone(r) : null; },
      insertOne: async (d) => { rows.push(structuredClone(d)); return {}; },
      deleteOne: async (f) => { const i = rows.findIndex((d) => match(d, f)); if (i >= 0) rows.splice(i, 1); return {}; },
      deleteMany: async () => ({}), updateMany: async () => ({}),
      updateOne: async (f, u, o = {}) => {
        let d = rows.find((x) => match(x, f));
        if (!d) { if (!o.upsert) return { matchedCount: 0 }; d = { ...f }; rows.push(d); }
        Object.assign(d, structuredClone(u.$set ?? {}));
        return { matchedCount: 1 };
      },
    };
  };
  return { collection: (n) => { if (!cols.has(n)) cols.set(n, make()); return cols.get(n); }, listCollections: () => ({ toArray: async () => [] }), cols };
}

const reply = (body, status = 200, headers = {}) => ({ status, ok: status < 300, body, headers });

/** Fausse autorité ACME : vérifie chaque signature, lit les défis là où un vrai serveur les lirait, signe le CSR. */
async function fakeAcme(world) {
  const ca = await createCa({ name: 'Faux ACME' });
  const orders = []; const authzs = []; let key = null; let n = 0; let badNonce = true;
  const nonces = new Set();
  const issueNonce = () => { const v = `n${++n}`; nonces.add(v); return v; };
  const url = (p) => `https://acme.test/${p}`;
  const problem = (type, status = 400) => reply({ type: `urn:ietf:params:acme:error:${type}` }, status, { 'replay-nonce': issueNonce() });
  const ok = (body, headers = {}, status = 200) => reply(body, status, { 'replay-nonce': issueNonce(), ...headers });
  const dec = (s) => (s ? JSON.parse(Buffer.from(s, 'base64url')) : null);
  const thumb = () => createHash('sha256').update(JSON.stringify({ crv: key.crv, kty: key.kty, x: key.x, y: key.y })).digest('base64url');

  return async (o) => {
    if (o.url.endsWith('/directory')) return reply({ newNonce: url('nonce'), newAccount: url('account'), newOrder: url('order') });
    if (o.url === url('nonce')) return reply(null, 200, { 'replay-nonce': issueNonce() });
    assert.equal(o.headers['content-type'], 'application/jose+json');
    const jws = JSON.parse(o.body); const head = dec(jws.protected); const payload = dec(jws.payload);
    assert.equal(head.url, o.url);
    if (head.jwk) key = head.jwk; else assert.equal(head.kid, url('acct/1'));
    assert.ok(verify('sha256', Buffer.from(`${jws.protected}.${jws.payload}`), { key: createPublicKey({ key, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(jws.signature, 'base64url')));
    assert.ok(nonces.delete(head.nonce), 'nonce à usage unique');
    if (badNonce) { badNonce = false; return problem('badNonce'); }
    const path = o.url.slice('https://acme.test/'.length).split('/');
    if (path[0] === 'account') { world.accounts++; return ok({ status: 'valid' }, { location: url('acct/1') }, 201); }
    if (path[0] === 'order' && path.length === 1) {
      const id = orders.length;
      const authorizations = payload.identifiers.map((i) => {
        const a = authzs.length;
        const domain = i.value.replace(/^\*\./, '');
        authzs.push({ status: 'pending', identifier: { type: 'dns', value: domain }, challenges: ['dns-01', 'http-01'].map((type) => ({ type, url: url(`chall/${a}/${type}`), token: `tok${a}` })) });
        return url(`authz/${a}`);
      });
      orders.push({ status: 'pending', identifiers: payload.identifiers, authorizations, finalize: url(`finalize/${id}`) });
      return ok(orders[id], { location: url(`order/${id}`) }, 201);
    }
    if (path[0] === 'authz') return ok(authzs[path[1]]);
    if (path[0] === 'chall') {
      const authz = authzs[path[1]]; const token = `tok${path[1]}`;
      const expected = `${token}.${thumb()}`;
      const good = path[2] === 'http-01'
        ? await world.fetchHttp(token) === expected
        : world.txt(`_acme-challenge.${authz.identifier.value}`).includes(createHash('sha256').update(expected).digest('base64url'));
      authz.status = good ? 'valid' : 'invalid';
      return ok({});
    }
    if (path[0] === 'order') {
      const order = orders[path[1]];
      if (order.status === 'pending' && order.authorizations.every((a) => authzs[a.split('/').pop()].status === 'valid')) order.status = 'ready';
      return ok(order);
    }
    if (path[0] === 'finalize') {
      const csr = new x509.Pkcs10CertificateRequest(Buffer.from(payload.csr, 'base64url'));
      const issuer = new x509.X509Certificate(ca.certificatePem);
      const signingKey = await crypto.subtle.importKey('pkcs8', createPrivateKey(ca.privateKeyPem).export({ type: 'pkcs8', format: 'der' }), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
      const cert = await x509.X509CertificateGenerator.create({ serialNumber: '01ab', subject: csr.subject, issuer: issuer.subject, publicKey: csr.publicKey, signingKey, signingAlgorithm: { name: 'ECDSA', hash: 'SHA-256' }, notBefore: new Date(Date.now() - 60_000), notAfter: new Date(Date.now() + 90 * 86_400_000), extensions: csr.extensions });
      Object.assign(orders[path[1]], { status: 'valid', certificate: url(`cert/${path[1]}`) });
      world.issued[path[1]] = `${cert.toString('pem')}\n${ca.certificatePem}`;
      return ok(orders[path[1]]);
    }
    if (path[0] === 'cert') return ok(world.issued[path[1]]);
    return problem('malformed');
  };
}

async function setup() {
  const world = { records: [], issued: {}, accounts: 0, seq: 0, fetchHttp: async () => null };
  world.txt = (name) => world.records.filter((r) => r.type === 'TXT' && r.name === name).map((r) => String(r.content).replace(/^"|"$/g, ''));
  const acme = await fakeAcme(world);
  const rest = { async request(o) {
    const target = new URL(o.url ?? o.path, o.baseUrl);
    if (target.host.endsWith('letsencrypt.org') || target.host === 'acme.test') return acme({ ...o, url: target.href });
    if (target.host === 'cloudflare-dns.com') return reply(JSON.stringify({ Answer: world.txt(o.query.name).map((v) => ({ data: `"${v}"` })) }));
    if (o.auth?.token !== TOKEN) return reply({ success: false }, 401);
    const ok = (result) => reply({ success: true, result, result_info: { total_pages: 1 } });
    if (o.path === 'zones') return ok([{ id: 'z1', name: 'example.com', name_servers: ['a.ns'] }]);
    const byId = world.records.find((r) => o.path.endsWith(`/${r.id}`));
    if (o.method === 'GET' && byId) return ok(byId);
    if (o.method === 'GET') return ok(world.records.filter((r) => (!o.query.type || r.type === o.query.type) && (!o.query.name || r.name === o.query.name)));
    if (o.method === 'POST') { const rec = { id: String(++world.seq).padStart(32, '0'), ...o.json }; world.records.push(rec); return ok(rec); }
    const i = world.records.findIndex((r) => o.path.endsWith(`/${r.id}`));
    if (o.method === 'DELETE') world.records.splice(i, 1); else Object.assign(world.records[i], o.json);
    return ok({});
  } };

  const repos = memoryRepos();
  const pw = await hashPassword('correct-horse');
  await repos.users.create({ email: 'admin@x.io', passwordHash: pw, role: 'admin' });
  await repos.users.create({ email: 'viewer@x.io', passwordHash: pw, role: 'viewer' });
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(40), LOG_LEVEL: 'silent', SCHEDULER_ENABLED: 'false' });
  const db = fakeDb();
  const app = await buildServer({ withDb: false, repos, config, db, crypto: createCrypto({ masterKey: 'e'.repeat(64) }), connectorOverrides: { rest } });
  await app.ready();
  cleanups.push(() => app.close());
  const login = async (email) => ({ authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'correct-horse' } })).json().accessToken}` });
  const admin = await login('admin@x.io'); const viewer = await login('viewer@x.io');
  const events = [];
  app.modules.bus.onAny((e) => { if (e.moduleId === 'certificates') events.push(e); });
  assert.equal(app.modules.registry.get('certificates').status, 'loaded', String(app.modules.registry.get('certificates').error));
  const mk = async (moduleId, name, cfg) => {
    const r = await app.inject({ method: 'POST', url: '/api/instances', headers: admin, payload: { moduleId, name, config: { instanceName: name, ...cfg } } });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const call = (inst, method, path, payload, headers = admin) => app.inject({ method, url: `/api/modules/certificates/instances/${inst.id}${path}`, headers, payload });
  const issue = async (inst, body) => {
    const r = await call(inst, 'POST', '/certificates', body);
    assert.equal(r.statusCode, 200, r.body);
    await S.idle();
    return one(inst, r.json().certId);
  };
  const one = async (inst, certId) => (await call(inst, 'GET', '/certificates')).json().certificates.find((c) => c.certId === certId);
  const reveal = async (id) => (await app.inject({ method: 'POST', url: `/api/vault/credentials/${id}/reveal`, headers: admin, payload: {} })).json();
  return { app, db, repos, world, admin, viewer, mk, call, issue, one, events, reveal };
}

const chainOf = (pem) => pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g).map((c) => new X509Certificate(c));

test('noms : normalisation, refus des IP et des noms sans domaine pour ACME', () => {
  assert.deepEqual(parseNames(['Site.Example.com.', 'site.example.com', '*.example.com', '10.0.0.1']), ['site.example.com', '*.example.com', '10.0.0.1']);
  for (const bad of [[], ['a b'], ['*.*.x'], ['http://x.io']]) assert.throws(() => parseNames(bad), /invalid_names/);
  for (const bad of [['10.0.0.1'], ['nas']]) assert.throws(() => parseNames(bad, { acme: true }), /invalid_names_public/);
});

test('PKI : chaîne vérifiable, SAN IP, jamais au-delà de l\'autorité, auto-signé RSA', async () => {
  const ca = await createCa({ name: 'Labo', years: 1 });
  const leaf = await issueLocal({ names: ['nas.lan', '10.0.0.2'], ca, days: 825 });
  const [cert, root] = chainOf(leaf.certificatePem);
  assert.ok(cert.verify(root.publicKey) && cert.checkIssued(root));
  assert.ok(cert.checkHost('nas.lan') && cert.checkIP('10.0.0.2'));
  assert.ok(Date.parse(cert.validTo) <= Date.parse(root.validTo));
  assert.ok(cert.checkPrivateKey(createPrivateKey(leaf.privateKeyPem)));
  const self = await issueLocal({ names: ['x.lan'], days: 10, keyType: 'rsa' });
  const [only] = chainOf(self.certificatePem);
  assert.equal(only.publicKey.asymmetricKeyType, 'rsa');
  assert.ok(only.verify(only.publicKey));
});

test('CA interne : entrée de coffre, renouvellement sur place, viewer refusé, aucune clé privée exposée', async () => {
  const { mk, call, issue, one, reveal, viewer, events } = await setup();
  const inst = await mk('certificates', 'CA', { kind: 'internal-ca' });
  const cert = await issue(inst, { names: ['nas.lan'] });
  assert.equal(cert.status, 'valid', cert.error);
  assert.ok(cert.vaultId && cert.notAfter);
  const first = (await reveal(cert.vaultId)).secretPayload;
  const ca = (await call(inst, 'GET', '/ca')).json().certificatePem;
  assert.ok(chainOf(first.certificatePem)[0].checkIssued(new X509Certificate(ca)));
  assert.ok(!(await call(inst, 'GET', '/certificates')).body.includes('PRIVATE KEY'));

  await call(inst, 'POST', `/certificates/${cert.certId}/renew`);
  await S.idle();
  const again = await one(inst, cert.certId);
  assert.equal(again.vaultId, cert.vaultId, 'même entrée : les liaisons restent valables');
  assert.notEqual((await reveal(cert.vaultId)).secretPayload.certificatePem, first.certificatePem);
  assert.equal((await call(inst, 'GET', '/ca')).json().certificatePem, ca, 'la même autorité signe');
  assert.deepEqual(events.map((e) => e.type), ['certificates.issued', 'certificates.renewed']);

  assert.equal((await call(inst, 'POST', '/certificates', { names: ['a.lan'] }, viewer)).statusCode, 403);
  assert.equal((await call(inst, 'DELETE', `/certificates/${cert.certId}`)).statusCode, 200);
  assert.equal((await reveal(cert.vaultId)).error !== undefined, true);
});

test('Let\'s Encrypt DNS-01 : domaine et joker, via Domaines & DNS puis via Cloudflare, TXT nettoyés', async () => {
  const { mk, issue, world, reveal } = await setup();
  const le = await mk('certificates', 'LE', { kind: 'letsencrypt', acceptTos: true, email: 'a@example.com', environment: 'staging' });
  for (const [moduleId, extra] of [['domain-dns', { provider: 'cloudflare', cloudflareToken: TOKEN }], ['cloudflare', { apiToken: TOKEN }]]) {
    const dns = await mk(moduleId, `dns-${moduleId}`, extra);
    const cert = await issue(le, { names: ['example.com', '*.example.com'], challenge: 'dns-01', dnsModule: moduleId, dnsInstanceId: dns.id });
    assert.equal(cert.status, 'valid', `${moduleId}: ${cert.error}`);
    const [leaf] = chainOf((await reveal(cert.vaultId)).secretPayload.certificatePem);
    assert.ok(leaf.checkHost('example.com') && leaf.checkHost('www.example.com'));
    assert.deepEqual(world.records, [], `${moduleId}: TXT nettoyés`);
  }
  assert.equal(world.accounts, 1, 'compte ACME réutilisé');
});

test('Let\'s Encrypt : DNS manuel en deux temps, puis HTTP-01', async () => {
  const { mk, issue, call, one, world, app } = await setup();
  const le = await mk('certificates', 'LE', { kind: 'letsencrypt', acceptTos: true });
  const pending = await issue(le, { names: ['a.example.com'], challenge: 'dns-manual' });
  assert.equal(pending.status, 'manual', pending.error);
  const [rec] = pending.manualRecords;
  assert.equal(rec.name, '_acme-challenge.a.example.com');
  world.records.push({ id: 'manual', type: 'TXT', name: rec.name, content: rec.value });
  await call(le, 'POST', `/certificates/${pending.certId}/validate`);
  await S.idle();
  assert.equal((await one(le, pending.certId)).status, 'valid');

  // HTTP-01 : le défi est lu par une vraie requête sur l'écouteur du cœur (port 80 : ignoré s'il est déjà pris).
  world.fetchHttp = async (token) => (await fetch(`http://127.0.0.1/.well-known/acme-challenge/${token}`)).text();
  const http = await issue(le, { names: ['b.example.com'], challenge: 'http-01' });
  if (http.error !== 'PORT_IN_USE') assert.equal(http.status, 'valid', http.error);
  assert.ok(app);
});

test('refus : CGU, fournisseur DNS absent, joker en HTTP-01 ; échec noté avec recul', async () => {
  const { mk, call, issue, world, events } = await setup();
  const le = await mk('certificates', 'LE', { kind: 'letsencrypt' });
  for (const body of [{ names: ['a.example.com'], challenge: 'dns-01' }, { names: ['*.example.com'], challenge: 'http-01' }, { names: ['10.0.0.1'] }]) {
    assert.equal((await call(le, 'POST', '/certificates', body)).statusCode, 400);
  }
  const cert = await issue(le, { names: ['a.example.com'], challenge: 'dns-manual' });
  assert.deepEqual([cert.status, cert.error, cert.attempts], ['failed', 'TOS_NOT_ACCEPTED', 1]);
  assert.ok(Date.parse(cert.nextAttemptAt) > Date.now());
  assert.equal(events.at(-1).type, 'certificates.renewal_failed');
  assert.equal(world.accounts, 0);
});
