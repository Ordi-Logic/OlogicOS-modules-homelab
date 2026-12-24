// Fournisseur LXC du déploiement d'instances : API Proxmox simulée au niveau du connecteur REST.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProvisioner, addressOf } from '../backend/provisioner.js';

const UPID = 'UPID:pve1:0001:0002:65000000:vzcreate:120:root@pam!ologicos:';
const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIabcdefghijklmnopqrstuvwxyz0123456789ABCDEF ologicos-deploy';

function fake({ interfaces = [[{ name: 'lo', inet: '127.0.0.1/8' }, { name: 'eth0', inet: '10.0.0.42/24' }]], guests = [], exitstatus = 'OK' } = {}) {
  const calls = []; let polls = 0;
  const request = async ({ path, method, json }) => {
    calls.push({ path, method, body: json });
    const data = (() => {
      if (path === 'nodes') return [{ node: 'pve2', status: 'online' }, { node: 'pve1', status: 'online' }, { node: 'mort', status: 'offline' }];
      if (path === 'cluster/nextid') return '120';
      if (path.endsWith('/status')) return { status: 'stopped', exitstatus };
      if (path.endsWith('/interfaces')) return interfaces[Math.min(polls++, interfaces.length - 1)];
      if (path.endsWith('/storage')) return [{ storage: 'local', content: 'vztmpl', active: 1 }, { storage: 'lvm', content: 'rootdir', active: 1 }];
      if (path.endsWith('/network')) return [{ iface: 'vmbr0' }];
      if (path.endsWith('/content')) return [{ volid: 'local:vztmpl/debian-12.tar.zst' }, { volid: 'local:vztmpl/alpine-3.tar.xz' }];
      if (path.endsWith('/lxc') && method === 'GET') return guests;
      if (path.endsWith('/status/current')) return { status: 'stopped' };
      if (path.endsWith('/config')) return { hostname: 'app' };
      return UPID;
    })();
    return { status: 200, body: { data } };
  };
  const ctx = { events: { emit() {} }, connectors: { rest: { request } }, getInstance: async () => ({ id: 'i1', config: { host: 'pve.lan', apiTokenId: 'root@pam!ologicos', apiTokenSecret: 'secret-value-123' } }) };
  return { p: createProvisioner(ctx, { pollMs: 1, ipTimeoutMs: 20 }), calls };
}
const spec = { node: 'pve1', hostname: 'app', ostemplate: 'local:vztmpl/debian-12.tar.zst', storage: 'lvm', diskGiB: 8, cores: 2, memory: 2048, bridge: 'vmbr0', password: 'S3cret-pass', sshKeys: KEY };

test('options : nœuds en ligne, seuls les modèles Debian/Ubuntu', async () => {
  const o = await fake().p.options('i1');
  assert.deepEqual(o.nodes, ['pve1', 'pve2']); assert.equal(o.node, 'pve1');
  assert.deepEqual(o.templates, ['local:vztmpl/debian-12.tar.zst']);
});

test('create : LXC non privilégié démarré, adresse DHCP attendue, référence signalée dès la création', async () => {
  const { p, calls } = fake({ interfaces: [[], [{ name: 'eth0', 'ip-addresses': [{ 'ip-address': '10.0.0.43' }] }]] });
  let ref;
  const r = await p.create('i1', spec, { onCreated: (x) => { ref = x; } });
  assert.deepEqual(r, { node: 'pve1', vmid: 120, hostname: 'app', ip: '10.0.0.43' });
  assert.deepEqual(ref, { node: 'pve1', vmid: 120, hostname: 'app' });
  const body = calls.find((c) => c.method === 'POST').body;
  assert.equal(body.unprivileged, 1); assert.equal(body.features, 'nesting=1'); assert.equal(body.start, 1);
  assert.match(body.net0, /ip=dhcp/);
});

test('create : IP fixe reprise sans interroger les interfaces ; sans adresse → no_ip ; modèle non géré refusé', async () => {
  const a = fake();
  assert.equal((await a.p.create('i1', { ...spec, ip: '10.0.0.50/24', gw: '10.0.0.1' })).ip, '10.0.0.50');
  assert.ok(!a.calls.some((c) => c.path.endsWith('/interfaces')));
  await assert.rejects(fake({ interfaces: [[]] }).p.create('i1', spec), (e) => e.code === 'no_ip');
  await assert.rejects(a.p.create('i1', { ...spec, ostemplate: 'local:vztmpl/alpine-3.tar.xz' }), (e) => e.code === 'invalid_input');
  await assert.rejects(fake({ exitstatus: 'boom' }).p.create('i1', spec), (e) => e.code === 'clone_failed');
});

test('destroy : seulement le VMID qui porte encore le nom créé ; absent = rien à faire', async () => {
  const ref = { node: 'pve1', vmid: 120, hostname: 'app' };
  const gone = fake(); await gone.p.destroy('i1', ref);
  assert.ok(!gone.calls.some((c) => c.method === 'DELETE'));
  const other = fake({ guests: [{ vmid: 120, name: 'autre', status: 'stopped' }] });
  await assert.rejects(other.p.destroy('i1', ref), (e) => e.code === 'name_mismatch');
  const run = fake({ guests: [{ vmid: 120, name: 'app', status: 'running' }] });
  await run.p.destroy('i1', ref);
  assert.ok(run.calls.some((c) => c.path.endsWith('/status/stop')) && run.calls.some((c) => c.method === 'DELETE'));
});

test('addressOf : ignore la boucle locale et le lien local', () => {
  assert.equal(addressOf([{ name: 'eth0', inet: '169.254.1.2/16' }]), null);
  assert.equal(addressOf(undefined), null);
});
