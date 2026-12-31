// Module syslog-server : analyse, cadrage, filterlog, règles, file d'écriture, puis runtime réel (écoutes du cœur en UDP/TCP/TLS) sur une base en mémoire.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import net from 'node:net';
import tls from 'node:tls';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createListenerManager } from '../../../core/backend/src/listeners/index.js';
import { readConfig, parseSources } from '../backend/config.js';
import { parseMessage, createFramer } from '../backend/parse.js';
import { parseFilterlog } from '../backend/filterlog.js';
import { cleanRule, createEvaluator } from '../backend/rules.js';
import { createWriter } from '../backend/writer.js';
import { buildFilter } from '../backend/search.js';
import { canSee } from '../backend/live.js';
import { createRuntime } from '../backend/runtime.js';

const cleanups = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()(); });

const FILTERLOG = '5,,,fae559338f65e11c53669fc3642c93c2,igb0,match,block,in,4,0x0,,64,1234,0,DF,6,tcp,60,203.0.113.9,192.168.1.10,51000,22,0,S,1,,64240,,mss';
const NOW = new Date(2026, 11, 28, 12, 0, 0);

test('analyse : RFC 3164 (OPNsense), RFC 5424 avec données structurées, ligne brute', () => {
  const a = parseMessage(`<134>Dec 28 11:59:58 OPNsense.lan filterlog[123]: ${FILTERLOG}`, { now: NOW });
  assert.equal(a.facility, 16); assert.equal(a.severity, 6); assert.equal(a.host, 'OPNsense.lan'); assert.equal(a.app, 'filterlog'); assert.equal(a.pid, '123'); assert.equal(a.message, FILTERLOG);
  assert.equal(a.deviceTime.getFullYear(), 2026);
  const b = parseMessage('<27>1 2026-12-28T11:00:00+01:00 nas sshd 42 - [x@1 k="a \\] b"] Échec d’authentification', { now: NOW });
  assert.equal(b.severity, 3); assert.equal(b.app, 'sshd'); assert.equal(b.msgId, null); assert.equal(b.message, '[x@1 k="a \\] b"] Échec d’authentification');
  assert.equal(b.deviceTime.toISOString(), '2026-12-28T10:00:00.000Z');
  const c = parseMessage('n’importe quoi\nsur deux lignes', { now: NOW });
  assert.equal(c.severity, 5); assert.equal(c.format, 'raw'); assert.equal(c.message, 'n’importe quoi sur deux lignes');
  assert.equal(parseMessage('\n\0', { now: NOW }), null);
  // Année précédente : un message de décembre reçu début janvier.
  assert.equal(parseMessage('<13>Dec 31 23:59:00 h a: x', { now: new Date(2027, 0, 1, 0, 1) }).deviceTime.getFullYear(), 2026);
});

test('cadrage TCP : comptage d’octets et lignes, fragments, trames trop longues', () => {
  const f = createFramer({ maxFrame: 64 });
  const got = [];
  const push = (s) => got.push(...f.push(Buffer.from(s)).map(String));
  push('<13>un\n<13>de'); push('ux\n1'); push('0 <13>trois'); push('!<13>quatre\n');
  assert.deepEqual(got, ['<13>un', '<13>deux', '<13>trois!', '<13>quatre']);
  got.length = 0;
  push(`200 <${'a'.repeat(100)}`); push(`${'a'.repeat(99)}<13>ok\n`);        // trame comptée trop longue : ignorée
  assert.deepEqual(got, ['<13>ok']);
  got.length = 0;
  push('x'.repeat(100)); push('y'.repeat(100)); push('\n<13>après\n<13>fin');   // ligne sans fin : tronquée
  assert.equal(got[0].length, 64); assert.equal(got[1], '<13>après');
  assert.deepEqual(f.end().map(String), ['<13>fin']);
});

test('filterlog : IPv4, IPv6, lignes qui n’en sont pas', () => {
  assert.deepEqual(parseFilterlog(FILTERLOG), { action: 'block', dir: 'in', ipv: 4, iface: 'igb0', reason: 'match', rule: 'fae559338f65e11c53669fc3642c93c2', proto: 'tcp', src: '203.0.113.9', dst: '192.168.1.10', sport: 51000, dport: 22 });
  const v6 = parseFilterlog('7,,,abc,igb1,match,pass,out,6,0x00,0x0,64,udp,17,40,fe80::1,2001:db8::2,1000,53,40');
  assert.equal(v6.src, 'fe80::1'); assert.equal(v6.dport, 53); assert.equal(v6.proto, 'udp');
  assert.equal(parseFilterlog('a,b,c'), null);
  assert.equal(parseFilterlog(FILTERLOG.replace('203.0.113.9', 'pas-une-ip')), null);
});

test('configuration : sources, défauts, erreurs', () => {
  const { cfg, errors } = readConfig({ sources: '192.168.1.1 OPNsense\n10.0.0.0/8, ::1' });
  assert.deepEqual(errors, []);
  assert.deepEqual([cfg.transports.udp.port, cfg.transports.tcp.enabled, cfg.transports.tls.enabled, cfg.retentionDays], [514, true, false, 30]);
  assert.equal(cfg.sources[0].name, 'OPNsense'); assert.equal(cfg.sources[1].test('10.9.9.9'), true); assert.equal(cfg.sources[1].test('::ffff:10.1.1.1'), true); assert.equal(cfg.sources[0].test('192.168.1.2'), false);
  assert.equal(parseSources('300.1.1.1\n10.0.0.0/99').invalid, true);
  assert.deepEqual(readConfig({ udpEnabled: false, tcpEnabled: false }).errors, ['NO_TRANSPORT']);
  assert.deepEqual(readConfig({ tlsEnabled: true }).errors, ['CERT_MISSING']);
  assert.deepEqual(readConfig({ retentionDays: 0 }).errors, ['RETENTION']);
});

test('règles : validation, seuil sur fenêtre, silence, critères', () => {
  assert.equal(cleanRule({ name: 'x' }).error, 'NO_CRITERIA');
  assert.equal(cleanRule({ name: '', app: 'a' }).error, 'NAME');
  assert.equal(cleanRule({ name: 'x', app: 'a', threshold: 0 }).error, 'NUMBER');
  let t = 1000;
  const ev = createEvaluator({ now: () => t });
  ev.replace([{ _id: 'r', ...cleanRule({ name: 'ssh', app: 'sshd', contains: 'failed', source: '10.0.0.0/8', threshold: 3, windowSec: 10, cooldownSec: 60 }).rule }]);
  const doc = { app: 'sshd', message: 'Failed password', sourceIp: '10.1.1.1', severity: 4 };
  const at = (ms, d = doc) => { t = ms; return ev.feed(d).length; };
  assert.equal(at(1000), 0); assert.equal(at(2000, { ...doc, sourceIp: '11.0.0.1' }), 0); assert.equal(at(3000), 0);
  assert.equal(at(20_000), 0); // les deux premiers sont sortis de la fenêtre
  assert.equal(at(21_000), 0); assert.equal(at(22_000), 1);
  assert.equal(at(23_000) + at(24_000) + at(25_000), 0); // silence
});

test('file d’écriture : lots, contre-pression, abandon au-delà du plafond', async () => {
  let release; const gate = new Promise((r) => { release = r; }); const lots = [];
  const w = createWriter(async (docs) => { await gate; lots.push(docs.length); }, { batch: 2, softMax: 3, hardMax: 4, flushMs: 10 });
  const results = [1, 2, 3, 4, 5, 6, 7].map((i) => w.push({ i }));
  assert.equal(results[0], 'ok'); assert.ok(results.includes('full')); assert.equal(results.at(-1), 'dropped');
  let drained = false; w.onDrain(() => { drained = true; });
  release(); await w.stop();
  assert.equal(drained, true); assert.equal(lots.reduce((a, b) => a + b, 0) + w.takeDropped(), 7);
});

test('recherche : texte échappé, curseur et adresses validés ; visibilité', () => {
  const f = buildFilter({ q: '.*(x', severity: '3', source: '10.0.0.1', action: 'block', dport: '22' });
  assert.equal(f.message.$regex, '\\.\\*\\(x'); assert.deepEqual(f.severity, { $lte: 3 }); assert.equal(f.sourceIp, '10.0.0.1'); assert.equal(f['fw.dport'], 22);
  assert.throws(() => buildFilter({ cursor: 'x' }), { code: 'INVALID_INPUT' });
  assert.throws(() => buildFilter({ src: '{"$ne":1}' }), { code: 'INVALID_INPUT' });
  assert.equal(canSee({ role: 'operator', _id: 'u1' }, { visibility: 'private', ownerId: 'u2' }), false);
  assert.equal(canSee({ role: 'operator', _id: 'u1' }, { visibility: 'private', ownerId: 'u1' }), true);
  assert.equal(canSee({ role: 'admin', _id: 'x' }, { visibility: 'private', ownerId: 'u2' }), true);
});

// --- runtime réel ----------------------------------------------------------------------------------------------------------
function fakeDb() {
  let seq = 0;
  const cols = new Map();
  const rows = (n) => cols.get(n) ?? cols.set(n, []).get(n);
  const match = (d, f) => Object.entries(f).every(([k, v]) => (v?.$lte !== undefined ? d[k] <= v.$lte : d[k] === v));
  const view = (name, iid) => {
    const mine = (f = {}) => rows(name).filter((d) => d.instanceId === iid && match(d, f));
    const cursor = (list) => ({ sort: () => cursor([...list].sort((a, b) => b.receivedAt - a.receivedAt)), skip: (n) => cursor(list.slice(n)), limit: (n) => cursor(list.slice(0, n)), toArray: async () => list });
    return {
      find: (f) => cursor(mine(f)),
      findOne: async (f) => mine(f)[0] ?? null,
      countDocuments: async (f) => mine(f).length,
      insertMany: async (docs) => { rows(name).push(...docs.map((d) => ({ ...d, instanceId: iid }))); },
      updateOne: async (f, u, o) => { const d = mine(f)[0]; if (d) Object.assign(d, u.$set); else if (o?.upsert) rows(name).push({ ...f, ...u.$set, instanceId: iid }); return { matchedCount: d ? 1 : 0 }; },
      updateMany: async (f, [stage]) => { const [, ms] = stage.$set.expiresAt.$add; for (const d of mine(f)) d.expiresAt = new Date(d.receivedAt.getTime() + ms); },
      deleteMany: async (f) => { const gone = new Set(mine(f)); cols.set(name, rows(name).filter((d) => !gone.has(d))); return { deletedCount: gone.size }; },
    };
  };
  return { rows, objectId: () => String(++seq), forInstance: (id) => ({ collection: (n) => view(n, String(id)) }), collection: () => ({ createIndex: async () => {} }) };
}

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const until = async (fn) => { for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('délai dépassé'); };

function makeCert() {
  const dir = mkdtempSync(join(tmpdir(), 'olsys-'));
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=syslog.test'], { stdio: 'ignore' });
    return { certificatePem: readFileSync(join(dir, 'c.pem'), 'utf8'), privateKeyPem: readFileSync(join(dir, 'k.pem'), 'utf8') };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

async function setup(config = {}) {
  const manager = createListenerManager({ log: { warn() {} }, policy: { minPort: 1, denyPorts: [] } });
  const db = fakeDb(); const events = [];
  const rt = createRuntime({ writerOptions: { flushMs: 10 } });
  rt.init({ db, listeners: manager.forModule('syslog-server'), logger: { warn() {} }, events: { emit: (type, payload) => events.push({ type, payload }) }, realtime: { emitToUser: () => {} } });
  const [udp, tcp, secure] = [await freePort(), await freePort(), await freePort()];
  const instance = { id: 'i1', name: 'Labo', config: { udpPort: udp, tcpPort: tcp, tlsPort: secure, bindAddress: '127.0.0.1', sources: '127.0.0.1 local', ...config } };
  cleanups.push(async () => { await rt.stop(); await manager.closeAll(); });
  return { rt, db, events, instance, ports: { udp, tcp, tls: secure }, messages: () => db.rows('messages') };
}
const sendUdp = (port, text) => new Promise((resolve) => { const c = dgram.createSocket('udp4'); c.send(text, port, '127.0.0.1', () => { c.close(); resolve(); }); });

test('runtime : réception UDP, TCP et TLS, message long, pare-feu décodé, expiration', async () => {
  const s = await setup({ tlsEnabled: true, ...makeCert(), retentionDays: 2 });
  const st = await s.rt.apply(s.instance);
  assert.deepEqual(s.rt.status(st).transports.map((t) => t.listening), [true, true, true]);
  assert.equal(st.health.status, 'ok');
  await sendUdp(s.ports.udp, `<134>Dec 28 11:59:58 fw filterlog[1]: ${FILTERLOG}`);
  await sendUdp(s.ports.udp, `<13>a: ${'x'.repeat(5000)}`);
  const c = net.connect(s.ports.tcp, '127.0.0.1'); c.write('<11>a: par tcp\n<13>a: sans fin');
  c.on('error', () => {});
  const t = tls.connect({ host: '127.0.0.1', port: s.ports.tls, rejectUnauthorized: false }, () => t.end('<13>a: par tls\n'));
  t.on('error', () => {});
  await until(() => s.messages().length === 4);
  c.end();
  await until(() => s.messages().length === 5);
  const fw = s.messages().find((m) => m.fw);
  assert.equal(fw.fw.dport, 22); assert.equal(fw.sourceName, 'local'); assert.equal(fw.instanceId, 'i1');
  assert.equal(fw.expiresAt - fw.receivedAt, 2 * 86_400_000);
  assert.deepEqual([...new Set(s.messages().map((m) => m.transport))].sort(), ['tcp', 'tls', 'udp']);
  assert.ok(s.messages().some((m) => m.message.length === 5000));
  assert.equal(s.rt.status(st).errors, 1);
});

test('runtime : source non autorisée refusée et comptée, puis autorisée ; liste retirée = connexion fermée', async () => {
  const s = await setup({ sources: '10.0.0.1' });
  const st = await s.rt.apply(s.instance);
  await sendUdp(s.ports.udp, '<13>a: refusé');
  const closed = new Promise((resolve) => { const c = net.connect(s.ports.tcp, '127.0.0.1'); c.on('close', resolve); c.on('error', () => {}); });
  await closed;
  await until(() => s.rt.rejected(st)[0]?.count === 2);
  assert.equal(s.messages().length, 0); assert.equal(s.rt.rejected(st)[0].ip, '127.0.0.1');

  s.instance.config.sources = '127.0.0.0/8';
  await s.rt.apply(s.instance);
  assert.deepEqual(s.rt.rejected(st), []);
  const c = net.connect(s.ports.tcp, '127.0.0.1'); c.on('error', () => {});
  const gone = new Promise((resolve) => c.on('close', resolve));
  c.write('<13>a: accepté\n');
  await until(() => s.messages().length === 1);
  s.instance.config.sources = '';
  await s.rt.apply(s.instance);
  await gone;
  assert.ok(st.health.issues.includes('NO_SOURCES'));
});

test('runtime : changement de rétention appliqué aux messages déjà reçus, plafond, règle → événement sans le texte', async () => {
  const s = await setup();
  await s.db.forInstance('i1').collection('rules').insertMany([]);
  s.db.rows('rules').push({ _id: 'r1', instanceId: 'i1', ...cleanRule({ name: 'secret', contains: 'mot-de-passe' }).rule });
  await s.rt.apply(s.instance);
  for (let i = 0; i < 3; i++) await sendUdp(s.ports.udp, `<12>a: mot-de-passe ${i}`);
  await until(() => s.messages().length === 3);
  const matched = s.events.filter((e) => e.type === 'syslog-server.rule_matched');
  assert.equal(matched.length, 1); assert.equal(matched[0].payload.rule, 'secret'); assert.ok(!JSON.stringify(matched[0].payload).includes('mot-de-passe'));

  s.instance.config.retentionDays = 90;
  await s.rt.apply(s.instance);
  assert.ok(s.messages().every((m) => m.expiresAt - m.receivedAt === 90 * 86_400_000));

  const base = Date.now();
  s.messages().splice(0, Infinity, ...Array.from({ length: 1005 }, (_, i) => ({ instanceId: 'i1', receivedAt: new Date(base - i * 1000) })));
  assert.equal(await s.rt.prune({ id: 'i1', config: { maxMessages: 1000 } }), 5);
  assert.equal(s.messages().length, 1000);
});

test('runtime : port occupé signalé, désactivation libère les ports même avec une connexion ouverte', async () => {
  const s = await setup();
  const blocker = net.createServer(); await new Promise((r) => blocker.listen(s.ports.tcp, '127.0.0.1', r));
  await s.rt.sync(s.instance);
  const st = s.rt.get('i1');
  assert.equal(st.health.status, 'degraded'); assert.ok(st.health.issues.includes('PORT_IN_USE'));
  assert.equal(s.events.filter((e) => e.type === 'syslog-server.bind_failed').length, 1);
  await new Promise((r) => blocker.close(r));
  await s.rt.sync(s.instance);
  assert.equal(st.health.status, 'ok');
  assert.equal(s.events.filter((e) => e.type === 'syslog-server.bind_recovered').length, 1);
  const c = net.connect(s.ports.tcp, '127.0.0.1'); c.on('error', () => {});
  await until(() => st.links.tcp.sockets.size === 1);
  await s.rt.release('i1');
  await assert.rejects(new Promise((resolve, reject) => { const x = net.connect(s.ports.tcp, '127.0.0.1', resolve); x.on('error', reject); }));
});
