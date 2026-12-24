// Création, clonage et suppression d'invités. Les mots de passe ne sont ni journalisés, ni renvoyés, ni persistés.
import { createClient, ProxError } from './client.js';
import { parseHardware } from './hardware.js';
import { audit } from './state.js';
import * as V from './validate.js';

const enc = encodeURIComponent;
const fail = (code) => { throw new ProxError(code); };
const upidOf = (r) => (typeof r === 'string' && V.UPID.test(r) ? r : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const opt = (v, fn) => (v === undefined || v === null || v === '' ? undefined : fn(v));
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

/** Listes proposées par les formulaires : VMID libre, stockages par contenu, ponts, modèles LXC et ISO. */
export async function createOptions(api, node) {
  const base = `nodes/${enc(V.checkNode(node))}`;
  const soft = (p) => p.catch(() => []); // droits partiels : la liste reste vide plutôt que de tout bloquer
  const [nextid, rows, nets] = await Promise.all([api.get('cluster/nextid'), api.get(`${base}/storage`), soft(api.get(`${base}/network`, { type: 'any_bridge' }))]);
  const active = arr(rows).filter((s) => Number(s.active) !== 0 && Number(s.enabled) !== 0 && V.STORAGE.test(String(s.storage)));
  const having = (content) => active.filter((s) => String(s.content ?? '').split(',').includes(content));
  const storages = (content) => having(content).map((s) => ({ storage: String(s.storage), availB: Number(s.avail) || null }));
  const volumes = async (content) => (await Promise.all(having(content).slice(0, 10).map((s) => soft(api.get(`${base}/storage/${enc(s.storage)}/content`, { content })))))
    .flat().map((v) => String(v.volid)).sort().slice(0, 500);
  const [isos, templates] = await Promise.all([volumes('iso'), volumes('vztmpl')]);
  return {
    nextid: Number(nextid) || null,
    storages: { images: storages('images'), rootdir: storages('rootdir') },
    bridges: arr(nets).map((n) => String(n.iface)).filter(Boolean).sort(),
    isos, templates,
  };
}

/** VMID demandé (libre) ou prochain VMID libre du cluster. */
async function pickVmid(api, wanted) {
  if (wanted === undefined || wanted === null || wanted === '') return V.checkVmid(await api.get('cluster/nextid'));
  const vmid = V.checkVmid(wanted);
  try { await api.get('cluster/nextid', { vmid }); } catch (e) { if (e.code === 'invalid_request') fail('vmid_taken'); throw e; }
  return vmid;
}

const flag = (v, dflt = false) => (V.checkBool(v ?? dflt) ? 1 : 0);
const netOptions = (input) => [
  opt(input.vlan, (v) => `tag=${V.checkVlan(v)}`),
  flag(input.firewall) ? 'firewall=1' : undefined,
].filter(Boolean);

const COMMON = ['vmid', 'cores', 'memory', 'storage', 'diskGiB', 'bridge', 'vlan', 'firewall', 'onboot', 'start', 'tags', 'description'];
const common = (input) => ({
  cores: V.checkInt(input.cores, 1, 512),
  memory: V.checkInt(input.memory, 16, 4_194_304),
  onboot: flag(input.onboot),
  start: flag(input.start),
  tags: opt(input.tags, V.normTags),
  description: opt(input.description, V.checkDescription),
});

export async function createContainer(api, node, input) {
  V.onlyKeys(input, [...COMMON, 'hostname', 'ostemplate', 'swap', 'ip', 'gw', 'password', 'sshKeys', 'unprivileged', 'nesting']);
  const password = opt(input.password, V.checkPassword);
  const keys = opt(input.sshKeys, V.checkSshKeys);
  if (!password && !keys) fail('credentials_required');
  const { ip, gw } = V.ipParts(input.ip ?? 'dhcp', input.gw);
  const net0 = ['name=eth0', `bridge=${V.checkBridge(input.bridge)}`, `ip=${ip}`, gw ? `gw=${gw}` : undefined, ...netOptions(input), 'type=veth'].filter(Boolean).join(',');
  const body = {
    hostname: V.checkHostname(input.hostname),
    ostemplate: V.checkTemplate(input.ostemplate),
    rootfs: `${V.checkStorage(input.storage)}:${V.checkSizeGiB(input.diskGiB)}`,
    swap: V.checkInt(input.swap ?? 512, 0, 4_194_304),
    unprivileged: flag(input.unprivileged, true),
    features: flag(input.nesting) ? 'nesting=1' : undefined,
    net0, password, 'ssh-public-keys': keys,
    ...common(input),
  };
  const path = `nodes/${enc(V.checkNode(node))}/lxc`;
  const vmid = await pickVmid(api, input.vmid);
  return { vmid, upid: upidOf(await api.post(path, clean({ vmid, ...body }))) };
}

export async function createVm(api, node, input) {
  V.onlyKeys(input, [...COMMON, 'name', 'sockets', 'iso', 'ostype', 'bios', 'tpm', 'agent', 'bus', 'nicModel']);
  const storage = V.checkStorage(input.storage);
  const bus = V.checkOne(V.DISK_BUSES, input.bus ?? 'scsi');
  const iso = opt(input.iso, V.checkIso);
  const bios = V.checkOne(V.BIOS, input.bios ?? 'seabios');
  const ovmf = bios === 'ovmf';
  const body = {
    name: V.checkHostname(input.name),
    sockets: V.checkInt(input.sockets ?? 1, 1, 16),
    cpu: 'x86-64-v2-AES',
    ostype: V.checkOne(V.OS_TYPES, input.ostype ?? 'l26'),
    scsihw: 'virtio-scsi-single',
    [`${bus}0`]: `${storage}:${V.checkSizeGiB(input.diskGiB)}`,
    net0: [V.checkOne(V.NIC_MODELS, input.nicModel ?? 'virtio'), `bridge=${V.checkBridge(input.bridge)}`, ...netOptions(input)].join(','),
    ide2: iso ? `${iso},media=cdrom` : undefined,
    boot: `order=${[`${bus}0`, iso ? 'ide2' : undefined, 'net0'].filter(Boolean).join(';')}`,
    agent: flag(input.agent, true),
    bios,
    machine: ovmf ? 'q35' : undefined,
    efidisk0: ovmf ? `${storage}:1,efitype=4m,pre-enrolled-keys=1` : undefined,
    tpmstate0: flag(input.tpm) ? `${storage}:1,version=v2.0` : undefined,
    ...common(input),
  };
  const path = `nodes/${enc(V.checkNode(node))}/qemu`;
  const vmid = await pickVmid(api, input.vmid);
  return { vmid, upid: upidOf(await api.post(path, clean({ vmid, ...body }))) };
}

// ── Clonage ─────────────────────────────────────────────────────────────────────────────────────
const POLL_MS = 2000;
const CLONE_TIMEOUT_MS = 30 * 60_000;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });

export async function waitTask(api, node, upid) {
  const url = `nodes/${enc(node)}/tasks/${enc(upid)}/status`;
  for (const end = Date.now() + CLONE_TIMEOUT_MS; Date.now() < end; await pause(POLL_MS)) {
    const s = await api.get(url);
    if (s?.status === 'stopped') return s.exitstatus === 'OK' || String(s.exitstatus ?? '').startsWith('WARNINGS') ? undefined : fail('clone_failed');
  }
  return fail('TIMEOUT');
}

/**
 * Clone un invité ou un modèle. Le clone est asynchrone : cloud-init et le démarrage sont appliqués après la tâche,
 * en arrière-plan (`followUp: true`). Ce suivi vit en mémoire : un redémarrage du backend l'interrompt.
 */
export async function cloneGuest(api, ctx, instance, node, type, vmid, input, userId) {
  V.checkType(type);
  const ci = type === 'qemu' ? ['ciuser', 'cipassword', 'sshKeys', 'ip', 'gw'] : [];
  V.onlyKeys(input, ['newid', 'name', 'full', 'storage', 'target', 'start', ...ci]);
  const source = V.guestPath(node, type, vmid);
  const full = V.checkBool(input.full ?? true);
  const storage = opt(input.storage, V.checkStorage);
  if (storage && !full) fail('invalid_input'); // un clone lié reste sur le stockage du modèle
  const target = opt(input.target, V.checkNode);
  const name = opt(input.name, V.checkHostname);
  const start = V.checkBool(input.start ?? false);
  const cloud = {};
  if (input.ciuser) cloud.ciuser = V.checkCiUser(input.ciuser);
  if (input.cipassword) cloud.cipassword = V.checkPassword(input.cipassword);
  if (input.sshKeys) cloud.sshkeys = encodeURIComponent(V.checkSshKeys(input.sshKeys));
  if (input.ip) { const p = V.ipParts(input.ip, input.gw); cloud.ipconfig0 = p.gw ? `ip=${p.ip},gw=${p.gw}` : `ip=${p.ip}`; } else if (input.gw) fail('invalid_input');
  const hasCloud = Object.keys(cloud).length > 0;
  if (hasCloud && !parseHardware(type, await api.get(`${source}/config`)).cloudInit) fail('no_cloudinit_drive');

  const newid = await pickVmid(api, input.newid);
  const upid = upidOf(await api.post(`${source}/clone`, clean({ newid, full: full ? 1 : 0, [type === 'lxc' ? 'hostname' : 'name']: name, storage, target })));
  const followUp = !!upid && (hasCloud || start);
  if (followUp) void afterClone(ctx, instance, { node, target: target ?? node, type, newid, upid, cloud: hasCloud ? cloud : null, start }, userId);
  return { vmid: newid, upid, followUp };
}

async function afterClone(ctx, instance, { node, target, type, newid, upid, cloud, start }, userId) {
  const label = `${type}/${newid}`;
  try {
    const api = createClient(instance.config, ctx); // sans le signal de la requête, déjà terminée
    await waitTask(api, node, upid);
    const path = V.guestPath(target, type, newid);
    if (cloud) await api.put(`${path}/config`, cloud);
    if (start) await api.post(`${path}/status/start`);
    await audit(ctx, instance, 'clone.finish', label, 'ok', userId);
  } catch (e) {
    await audit(ctx, instance, 'clone.finish', label, e.code ?? 'error', userId).catch(() => {});
  }
}

/** Suppression : invité arrêté, pas un modèle, et nom exact confirmé (VMID si l'invité n'a pas de nom). */
export async function deleteGuest(api, node, type, vmid, confirmName) {
  const path = V.guestPath(node, type, vmid);
  const [status, cfg] = await Promise.all([api.get(`${path}/status/current`), api.get(`${path}/config`)]);
  if (Number(cfg?.template) === 1) fail('guest_is_template');
  if (status?.status !== 'stopped') fail('guest_running');
  const name = (type === 'lxc' ? cfg?.hostname : cfg?.name) || String(V.checkVmid(vmid));
  if (confirmName !== name) fail('name_mismatch');
  return { upid: upidOf(await api.del(path, { purge: 1 })) };
}
