// Module domain-dns : adaptateurs face à de fausses API, puis module chargé par le loader réel.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';
import { createAdapter } from '../backend/providers/index.js';
import { setThrottle } from '../backend/http.js';
import { buildRrset, syncValues } from '../backend/records.js';
import { sigv4 } from '../backend/sign.js';
import { parseManual, rdapLookup, resetRdap, BOOTSTRAP } from '../backend/domains.js';

setThrottle(false);
const SECRET = 'very-secret-value-0123456789';
const cleanups = [];
afterEach(async () => { resetRdap(); while (cleanups.length) await cleanups.pop()(); });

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

const reply = (body, status = 200) => ({ status, ok: status < 300, body, headers: {} });
/** Contexte minimal d'adaptateur : `handler(opts, url)` répond, `calls` enregistre. */
function fake(handler) {
  const calls = [];
  const ctx = { connectors: { rest: { request: async (o) => {
    const url = new URL(o.url ?? o.path, o.baseUrl);
    for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    calls.push({ ...o, href: url.href, method: o.method });
    return handler(o, url);
  } } } };
  return { ctx, calls };
}
const zone = { id: 'example.com', name: 'example.com' };

test('modèle commun : validation avant tout appel', () => {
  assert.deepEqual(buildRrset({ type: 'a', name: '@', values: ['1.2.3.4', '1.2.3.4'] }, 'example.com'), { name: 'example.com', type: 'A', ttl: 3600, values: ['1.2.3.4'] });
  assert.equal(buildRrset({ type: 'MX', name: 'm', values: ['10 mx.example.com.'] }, 'example.com').values[0], '10 mx.example.com');
  assert.equal(buildRrset({ type: 'CAA', name: '@', values: ['0 issue letsencrypt.org'] }, 'example.com').values[0], '0 issue "letsencrypt.org"');
  for (const bad of [{ type: 'A', name: 'x', values: ['999.1.1.1'] }, { type: 'CNAME', name: '@', values: ['a.b'] }, { type: 'TXT', name: 'x', values: ['a\nb'] },
    { type: 'ZZ', name: 'x', values: ['a'] }, { type: 'A', name: 'bad name', values: ['1.2.3.4'] }, { type: 'A', name: 'x', values: [] }, { type: 'A', name: 'x', values: ['1.2.3.4'], ttl: 5 }]) {
    assert.throws(() => buildRrset(bad, 'example.com'), (e) => e.code.startsWith('invalid_'), JSON.stringify(bad));
  }
});

test('alignement des valeurs : modifie avant de créer, supprime l\'excédent', async () => {
  const ops = [];
  const run = (have, want) => syncValues(have.map((value) => ({ value })), want, { create: async (v) => ops.push(`+${v}`), update: async (r, v) => ops.push(`${r.value}>${v}`), remove: async (r) => ops.push(`-${r.value}`) });
  await run(['a', 'b'], ['a', 'c']); await run(['a'], ['a', 'd']); await run(['a', 'b'], ['b']);
  assert.deepEqual(ops, ['b>c', '+d', '-a']);
});

test('SigV4 : exemples officiels AWS', () => {
  const creds = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', region: 'us-east-1', now: new Date('2015-08-30T12:36:00Z') };
  assert.match(sigv4({ ...creds, service: 'service', method: 'GET', host: 'example.amazonaws.com', path: '/' }).authorization, /Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31$/);
  const iam = sigv4({ ...creds, service: 'iam', method: 'GET', host: 'iam.amazonaws.com', path: '/', query: 'Action=ListUsers&Version=2010-05-08', headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' } });
  assert.match(iam.authorization, /Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7$/);
});

test('identifiants manquants ou masqués : refus avant tout appel', () => {
  const { ctx, calls } = fake(() => reply({}));
  for (const cfg of [{ provider: 'godaddy' }, { provider: 'godaddy', godaddyToken: '********' }, { provider: 'nope' }]) assert.throws(() => createAdapter(cfg, ctx), (e) => ['AUTH', 'invalid_provider'].includes(e.code));
  assert.throws(() => createAdapter({ provider: 'google', googleServiceAccount: '{}' }, ctx), { code: 'invalid_service_account' });
  assert.throws(() => createAdapter({ provider: 'azure', azureTenantId: '../x', azureClientId: 'a', azureSubscriptionId: 'b', azureClientSecret: SECRET }, ctx), { code: 'invalid_config' });
  assert.equal(calls.length, 0);
});

test('Route 53 : lecture XML, alias en lecture seule, UPSERT signé et échappé', async () => {
  const { ctx, calls } = fake((o, url) => {
    if (o.method === 'POST') return reply('<ChangeResourceRecordSetsResponse><ChangeInfo/></ChangeResourceRecordSetsResponse>');
    if (url.pathname.endsWith('/rrset')) return reply(`<?xml version="1.0"?><R><ResourceRecordSets>
      <ResourceRecordSet><Name>\\052.example.com.</Name><Type>A</Type><TTL>60</TTL><ResourceRecords><ResourceRecord><Value>1.2.3.4</Value></ResourceRecord></ResourceRecords></ResourceRecordSet>
      <ResourceRecordSet><Name>example.com.</Name><Type>A</Type><AliasTarget><DNSName>lb.amazonaws.com.</DNSName></AliasTarget></ResourceRecordSet>
      <ResourceRecordSet><Name>example.com.</Name><Type>TXT</Type><TTL>300</TTL><ResourceRecords><ResourceRecord><Value>&quot;v=spf1 &quot; &quot;-all&quot;</Value></ResourceRecord></ResourceRecords></ResourceRecordSet>
      </ResourceRecordSets><IsTruncated>false</IsTruncated></R>`);
    return reply('<R><HostedZones><HostedZone><Id>/hostedzone/Z1</Id><Name>example.com.</Name><Config><PrivateZone>false</PrivateZone></Config></HostedZone></HostedZones><IsTruncated>false</IsTruncated></R>');
  });
  const a = createAdapter({ provider: 'route53', awsAccessKeyId: 'AKIA', awsSecretKey: SECRET }, ctx);
  const [z] = await a.listZones();
  const sets = await a.listRrsets(z);
  assert.deepEqual(sets.map((s) => [s.name, s.type, s.values[0], s.readOnly ?? false]), [['*.example.com', 'A', '1.2.3.4', false], ['example.com', 'A', 'lb.amazonaws.com', true], ['example.com', 'TXT', 'v=spf1 -all', false]]);
  await a.upsertRrset(z, { name: 'example.com', type: 'TXT', ttl: 300, values: ['a<b'] });
  const post = calls.at(-1);
  assert.match(post.body, /<Action>UPSERT<\/Action>.*<Value>&quot;a&lt;b&quot;<\/Value>/s);
  assert.match(post.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIA\//);
  assert.equal(JSON.stringify(calls).includes(SECRET), false);
});

test('Azure : jeton client_credentials et PUT par ensemble', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const zid = `/subscriptions/${id}/resourceGroups/rg/providers/Microsoft.Network/dnszones/example.com`;
  const { ctx, calls } = fake((o) => reply(o.method === 'GET' ? { value: o.path.includes('/all?') ? [{ name: '@', type: 'Microsoft.Network/dnszones/MX', properties: { TTL: 60, MXRecords: [{ preference: 10, exchange: 'mx.example.com.' }] } }] : [{ id: zid, name: 'example.com', properties: {} }] } : {}));
  const a = createAdapter({ provider: 'azure', azureTenantId: id, azureClientId: id, azureSubscriptionId: id, azureClientSecret: SECRET }, ctx);
  const [z] = await a.listZones();
  assert.deepEqual((await a.listRrsets(z))[0].values, ['10 mx.example.com']);
  await a.upsertRrset(z, { name: 'nas.example.com', type: 'A', ttl: 60, values: ['1.2.3.4'] });
  assert.equal(calls.at(-1).path, `${zid}/A/nas?api-version=2018-05-01`);
  assert.deepEqual(calls.at(-1).json, { properties: { TTL: 60, ARecords: [{ ipv4Address: '1.2.3.4' }] } });
  assert.equal(calls.at(-1).auth.type, 'token');
});

test('Google : compte de service, changement atomique', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const sa = JSON.stringify({ client_email: 'x@p.iam.gserviceaccount.com', project_id: 'proj-1', private_key: privateKey, token_uri: 'https://evil.example/' });
  const old = { name: 'nas.example.com.', type: 'A', ttl: 300, rrdatas: ['1.1.1.1'] };
  const { ctx, calls } = fake((o, url) => (url.host === 'oauth2.googleapis.com' ? reply({ access_token: 't', expires_in: 3600 }) : reply(o.path.endsWith('/rrsets') ? { rrsets: [old] } : {})));
  const a = createAdapter({ provider: 'google', googleServiceAccount: sa }, ctx);
  await a.upsertRrset({ id: 'z1', name: 'example.com' }, { name: 'nas.example.com', type: 'A', ttl: 60, values: ['2.2.2.2'] });
  assert.deepEqual(calls.at(-1).json, { deletions: [old], additions: [{ name: 'nas.example.com.', type: 'A', ttl: 60, rrdatas: ['2.2.2.2'] }] });
  assert.equal((await calls.at(-1).auth.provider.fetch()).token, 't');
  assert.equal(calls.at(-1).href, 'https://oauth2.googleapis.com/token'); // token_uri du fichier ignoré
});

test('GoDaddy : liste v3, écriture v1 par type et nom, expiration', async () => {
  const { ctx, calls } = fake((o) => {
    if (o.path === 'v1/domains') return reply([{ domain: 'example.com', expires: '2027-01-01T00:00:00Z', nameServers: ['ns1.x'], renewAuto: true }]);
    if (o.path.startsWith('v3/')) return reply({ items: [{ name: '@', type: 'MX', data: 'mx.example.com', priority: 5, ttl: 3600 }] });
    return reply('');
  });
  const a = createAdapter({ provider: 'godaddy', godaddyToken: 'pat' }, ctx);
  assert.deepEqual((await a.listRrsets(zone))[0].values, ['5 mx.example.com']);
  await a.upsertRrset(zone, { name: 'example.com', type: 'MX', ttl: 60, values: ['10 mx2.example.com'] });
  assert.equal(calls.at(-1).path, 'v1/domains/example.com/records/MX/%40');
  assert.deepEqual(calls.at(-1).json, [{ data: 'mx2.example.com', priority: 10, ttl: 600 }]);
  assert.equal((await a.domainInfo('example.com')).autoRenew, true);
  await assert.rejects(a.upsertRrset(zone, { name: 'example.com', type: 'CAA', values: [] }), { code: 'unsupported' });
});

test('easyDNS et DNS Made Easy : modification par identifiant', async () => {
  const e = fake((o) => reply(o.method === 'GET' ? (o.path.startsWith('domains/') ? { data: { index: ['example.com'] } } : { data: [{ id: 7, host: 'nas', type: 'A', ttl: '300', rdata: '1.1.1.1' }] }) : { status: 200 }));
  const easy = createAdapter({ provider: 'easydns', easydnsUser: 'me', easydnsToken: 't', easydnsKey: 'k', easydnsSandbox: true }, e.ctx);
  assert.equal((await easy.listZones())[0].name, 'example.com');
  await easy.upsertRrset(zone, { name: 'nas.example.com', type: 'A', ttl: 300, values: ['2.2.2.2'] });
  assert.equal(e.calls.at(-1).method, 'POST');
  assert.equal(e.calls.at(-1).href, 'https://sandbox.rest.easydns.net/zones/records/7?format=json');
  const d = fake((o) => reply(o.method === 'GET' ? { totalPages: 1, data: o.path === 'dns/managed' ? [{ id: 9, name: 'example.com' }] : [{ id: 3, name: 'www', type: 'CNAME', value: 'web', ttl: 60 }] } : ''));
  const dme = createAdapter({ provider: 'dnsmadeeasy', dnsmeApiKey: 'k', dnsmeSecretKey: SECRET }, d.ctx);
  const [z] = await dme.listZones();
  assert.deepEqual((await dme.listRrsets(z))[0].values, ['web.example.com']);
  await dme.deleteRrset(z, { name: 'www.example.com', type: 'CNAME' });
  assert.equal(d.calls.at(-1).path, 'dns/managed/9/records/3');
  assert.match(d.calls.at(-1).headers['x-dnsme-hmac'], /^[0-9a-f]{40}$/);
});

test('RDAP : serveurs de la liste IANA en HTTPS seulement, saisie manuelle', async () => {
  const { ctx, calls } = fake((o, url) => (url.href === BOOTSTRAP
    ? reply(JSON.stringify({ services: [[['com'], ['https://rdap.example-registry.net/v1/']], [['io'], ['http://insecure.test/']]] }))
    : reply(JSON.stringify({ events: [{ eventAction: 'expiration', eventDate: '2027-03-01T00:00:00Z' }], nameservers: [{ ldhName: 'NS1.X.NET.' }] }))));
  assert.deepEqual(await rdapLookup(ctx, 'example.com'), { expires: '2027-03-01T00:00:00.000Z', nameServers: ['ns1.x.net'], source: 'rdap' });
  assert.equal(await rdapLookup(ctx, 'example.io'), null);
  assert.equal(calls.some((c) => c.href.startsWith('http://')), false);
  assert.equal(parseManual('a.io=2027-05-01, x=nope').get('a.io').slice(0, 10), '2027-05-01');
});

// ── Module chargé par le cœur ────────────────────────────────────────────────────────────────
function fakeRest(world) {
  return { async request(o) {
    const url = new URL(o.url ?? o.path, o.baseUrl);
    if (url.pathname === '/cdn-cgi/trace') return reply(url.host.startsWith('[') ? '' : `ip=${world.ip}\n`);
    if (url.href === BOOTSTRAP) return reply(JSON.stringify({ services: [[['com'], ['https://rdap.test.net/']]] }));
    if (url.host === 'rdap.test.net') return reply(JSON.stringify({ events: [{ eventAction: 'expiration', eventDate: world.expires }], nameservers: world.ns.map((ldhName) => ({ ldhName })) }));
    if (url.host === 'www.duckdns.org') { world.duck.push(Object.fromEntries(Object.entries(o.query))); return reply(o.query.token === SECRET ? 'OK\n\n\nUPDATED' : 'KO'); }
    if (url.host === 'members.dyndns.org') { world.dyn.push(o.query); return reply(world.dynAnswer); }
    // Cloudflare
    if (o.auth.token !== SECRET) return reply({ success: false }, 401);
    const ok = (result) => reply({ success: true, result, result_info: { total_pages: 1 } });
    if (o.path === 'zones') return ok([{ id: 'z1', name: 'example.com', name_servers: ['a.ns'] }]);
    if (o.method === 'GET') return ok(world.records.filter((r) => (!o.query.type || r.type === o.query.type) && (!o.query.name || r.name === o.query.name)));
    if (o.method === 'POST') { world.records.push({ id: `r${world.records.length + 1}`, ...o.json }); return ok({}); }
    const i = world.records.findIndex((r) => o.path.endsWith(`/${r.id}`));
    if (o.method === 'DELETE') world.records.splice(i, 1); else Object.assign(world.records[i], o.json);
    return ok({});
  } };
}

async function setup() {
  const world = { ip: '203.0.113.7', expires: new Date(Date.now() + 10 * 86_400_000).toISOString(), ns: ['a.ns'], duck: [], dyn: [], dynAnswer: 'good 203.0.113.7',
    records: [{ id: 'r1', type: 'A', name: 'home.example.com', content: '198.51.100.1', ttl: 300, proxied: false }] };
  const repos = memoryRepos();
  const pw = await hashPassword('correct-horse');
  await repos.users.create({ email: 'admin@x.io', passwordHash: pw, role: 'admin' });
  await repos.users.create({ email: 'viewer@x.io', passwordHash: pw, role: 'viewer' });
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(40), LOG_LEVEL: 'silent', SCHEDULER_ENABLED: 'false' });
  const db = fakeDb();
  const app = await buildServer({ withDb: false, repos, config, db, crypto: createCrypto({ masterKey: 'e'.repeat(64) }), connectorOverrides: { rest: fakeRest(world) } });
  await app.ready();
  cleanups.push(() => app.close());
  const login = async (email) => ({ authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'correct-horse' } })).json().accessToken}` });
  const admin = await login('admin@x.io'); const viewer = await login('viewer@x.io');
  const events = [];
  app.modules.bus.onAny((e) => { if (e.moduleId === 'domain-dns') events.push(e); });
  const mk = async (name, cfg) => {
    const r = await app.inject({ method: 'POST', url: '/api/instances', headers: admin, payload: { moduleId: 'domain-dns', name, config: { instanceName: name, ...cfg } } });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const call = (inst, method, path, headers = admin, payload) => app.inject({ method, url: `/api/modules/domain-dns/instances/${inst.id}${path}`, headers, payload });
  return { app, db, world, admin, viewer, mk, call, events };
}

test('manifeste chargé ; collecte, alerte d\'expiration unique, DDNS, secrets absents', async () => {
  const { app, db, world, mk, call, events, admin } = await setup();
  assert.equal(app.modules.registry.get('domain-dns').status, 'loaded', String(app.modules.registry.get('domain-dns').error));
  const inst = await mk('CF', { provider: 'cloudflare', cloudflareToken: SECRET, ddnsEnabled: true, ddnsRecords: 'home.example.com' });
  const first = (await call(inst, 'POST', '/refresh')).json().snapshot;
  assert.equal(first.status, 'ok');
  assert.deepEqual([first.domains[0].name, first.domains[0].source], ['example.com', 'rdap']);
  assert.equal(world.records[0].content, '203.0.113.7');
  await call(inst, 'POST', '/refresh');
  assert.equal(events.filter((e) => e.type === 'domain-dns.domain.expiring').length, 1);
  world.ns = ['other.ns']; resetRdap(); await call(inst, 'POST', '/refresh');
  assert.equal(events.filter((e) => e.type === 'domain-dns.nameservers.changed').length, 1);
  const raw = JSON.stringify([first, events.map((e) => e.payload), [...db.cols.values()].map((c) => c.rows.filter((r) => r.moduleId !== 'x'))]);
  assert.equal(raw.includes(SECRET), false);
  assert.equal((await app.inject({ method: 'GET', url: `/api/instances/${inst.id}`, headers: admin })).json().config.cloudflareToken, '********');
});

test('routes : CRUD, doublon, viewer en lecture seule, test de connexion', async () => {
  const { app, world, mk, call, admin, viewer } = await setup();
  const inst = await mk('CF', { provider: 'cloudflare', cloudflareToken: SECRET });
  const url = '/zones/example.com/records';
  const body = { type: 'A', name: 'nas', values: ['192.0.2.10'] };
  assert.equal((await call(inst, 'POST', url, viewer, body)).statusCode, 403);
  assert.equal((await call(inst, 'POST', url, admin, body)).statusCode, 200);
  assert.equal((await call(inst, 'POST', url, admin, body)).statusCode, 409);
  assert.equal((await call(inst, 'PUT', url, admin, { ...body, values: ['192.0.2.11'] })).statusCode, 200);
  assert.equal(world.records.find((r) => r.name === 'nas.example.com').content, '192.0.2.11');
  assert.equal((await call(inst, 'DELETE', `${url}?type=A&name=nas`)).statusCode, 200);
  assert.equal(world.records.some((r) => r.name === 'nas.example.com'), false);
  assert.equal((await call(inst, 'GET', url, viewer)).statusCode, 200);
  const probe = (payload, headers = admin) => app.inject({ method: 'POST', url: '/api/modules/domain-dns/test-connection', headers, payload });
  assert.equal((await probe({ instanceId: inst.id, provider: 'cloudflare' })).json().ok, true);
  // Le secret stocké n'est jamais réutilisé pour un autre fournisseur.
  assert.deepEqual((await probe({ instanceId: inst.id, provider: 'godaddy' })).json(), { ok: false, error: 'AUTH' });
  assert.equal((await probe({ provider: 'cloudflare', cloudflareToken: SECRET }, viewer)).statusCode, 403);
});

test('DuckDNS : envoi seulement si l\'IP change ; TXT ; DynDNS suspendu après un refus', async () => {
  const { world, mk, call } = await setup();
  const duck = await mk('Duck', { provider: 'duckdns', duckdnsToken: SECRET, ddnsEnabled: true, ddnsRecords: 'maison.duckdns.org' });
  await call(duck, 'POST', '/refresh'); await call(duck, 'POST', '/refresh');
  assert.equal(world.duck.length, 1);
  world.ip = '203.0.113.8'; await call(duck, 'POST', '/refresh');
  assert.equal(world.duck.length, 2);
  assert.equal((await call(duck, 'PUT', '/zones/maison.duckdns.org/records', undefined, { type: 'TXT', name: '@', values: ['abc'] })).statusCode, 200);
  assert.equal(world.duck.at(-1).txt, 'abc');
  world.dynAnswer = 'badauth';
  const dyn = await mk('Dyn', { provider: 'dyndns', dyndnsUser: 'u', dyndnsKey: 'k', ddnsEnabled: true, ddnsRecords: 'a.dyndns.org' });
  await call(dyn, 'POST', '/refresh');
  world.ip = '203.0.113.9';
  const snap = (await call(dyn, 'POST', '/refresh')).json().snapshot;
  assert.equal(world.dyn.length, 1);
  assert.deepEqual([snap.status, snap.ddns.error], ['degraded', 'suspended']);
  world.dynAnswer = 'good 203.0.113.9';
  assert.equal((await call(dyn, 'POST', '/ddns/run', undefined, {})).json().results[0].status, 'updated');
});
