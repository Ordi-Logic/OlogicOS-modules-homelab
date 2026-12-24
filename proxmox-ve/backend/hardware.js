// Matériel d'un invité (disques, cartes réseau, ISO). Toujours lire la configuration, fusionner, puis écrire avec son
// `digest` : une modification concurrente est refusée par Proxmox, et les options non gérées ici (MAC, etc.) sont conservées.
import { ProxError } from './client.js';
import * as V from './validate.js';

const DISK_KEY = /^(rootfs|(scsi|virtio|sata|ide|mp)\d{1,3})$/;
const UNUSED_KEY = /^unused\d{1,3}$/;
const NET_KEY = /^net\d{1,2}$/;

const fail = (code) => { throw new ProxError(code); };
const byIndex = (a, b) => a.localeCompare(b, 'en', { numeric: true });

/** `a=1,b=2` ou `vol,a=1` → Map ordonnée ; un élément sans « = » est stocké avec la valeur null. */
export function parseProps(value) {
  const m = new Map();
  for (const part of String(value ?? '').split(',')) {
    if (!part) continue;
    const i = part.indexOf('=');
    m.set(i < 0 ? part : part.slice(0, i), i < 0 ? null : part.slice(i + 1));
  }
  return m;
}
const joinProps = (m) => [...m].map(([k, v]) => (v === null ? k : `${k}=${v}`)).join(',');

const volumeOf = (props) => {
  const [first] = props;
  return first && first[1] === null ? first[0] : props.get('file') ?? props.get('volume') ?? '';
};
const isCdrom = (p) => p.get('media') === 'cdrom';
const isCloudInit = (p) => volumeOf(p).includes('cloudinit');

/** Disque de démarrage : premier disque (hors CD) de l'ordre de boot, à défaut le premier disque. */
function bootDisk(type, cfg, disks) {
  if (type === 'lxc') return 'rootfs';
  const keys = disks.map((d) => d.key);
  const order = String(parseProps(cfg.boot).get('order') ?? '').split(';').filter(Boolean);
  return order.find((k) => keys.includes(k)) ?? (keys.includes(cfg.bootdisk) ? cfg.bootdisk : keys[0] ?? null);
}

/** Vue en liste blanche du matériel d'une configuration brute. */
export function parseHardware(type, cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const disks = []; const unused = []; const nics = []; let cdrom = null; let cloudInit = false;
  for (const key of Object.keys(c).sort(byIndex)) {
    if (DISK_KEY.test(key)) {
      const p = parseProps(c[key]);
      if (type === 'qemu' && isCloudInit(p)) cloudInit = true;
      else if (type === 'qemu' && isCdrom(p)) { const v = volumeOf(p); cdrom ??= { key, volume: v === 'none' ? null : v }; }
      else disks.push({ key, volume: volumeOf(p), size: p.get('size') ?? null, mountPath: type === 'lxc' ? p.get('mp') ?? null : null });
    } else if (UNUSED_KEY.test(key)) unused.push({ key, volume: String(c[key]) });
    else if (NET_KEY.test(key)) {
      const p = parseProps(c[key]);
      const model = type === 'qemu' ? [...p.keys()][0] : null;
      nics.push({
        key, model, mac: (type === 'qemu' ? p.get(model) : p.get('hwaddr')) ?? null, name: p.get('name') ?? null,
        bridge: p.get('bridge') ?? null, vlan: p.get('tag') ? Number(p.get('tag')) : null, firewall: p.get('firewall') === '1',
        ip: p.get('ip') ?? null, gw: p.get('gw') ?? null,
      });
    }
  }
  const boot = bootDisk(type, c, disks);
  return { disks: disks.map((d) => ({ ...d, boot: d.key === boot })), unused, nics, cdrom, cloudInit };
}

async function read(api, node, type, vmid) {
  const path = V.guestPath(node, type, vmid);
  const cfg = await api.get(`${path}/config`);
  return { path, cfg: cfg ?? {}, hw: parseHardware(type, cfg) };
}
const write = (api, path, cfg, body) => api.put(`${path}/config`, { ...body, ...(cfg.digest ? { digest: String(cfg.digest) } : {}) });

const freeSlot = (cfg, prefix, count) => {
  for (let i = 0; i < count; i += 1) if (cfg[`${prefix}${i}`] === undefined) return `${prefix}${i}`;
  return fail('no_free_slot');
};

export async function addDisk(api, node, type, vmid, input) {
  V.checkType(type);
  V.onlyKeys(input, ['storage', 'sizeGiB', ...(type === 'lxc' ? ['path', 'backup'] : ['bus'])]);
  const spec = `${V.checkStorage(input.storage)}:${V.checkSizeGiB(input.sizeGiB)}`;
  const mount = type === 'lxc' ? V.checkMountPath(input.path) : null;
  const bus = type === 'qemu' ? V.checkOne(V.DISK_BUSES, input.bus ?? 'scsi') : 'mp';
  const backup = V.checkBool(input.backup ?? true);
  const { path, cfg, hw } = await read(api, node, type, vmid);
  if (mount && hw.disks.some((d) => d.mountPath === mount)) fail('mount_in_use');
  const key = freeSlot(cfg, bus, type === 'lxc' ? 256 : V.BUS_SLOTS[bus]);
  await write(api, path, cfg, { [key]: mount ? `${spec},mp=${mount},backup=${backup ? 1 : 0}` : spec });
  return { key };
}

/** Agrandissement seulement (`+N G`) : Proxmox ne sait pas réduire un disque. */
export async function resizeDisk(api, node, type, vmid, key, input) {
  V.onlyKeys(input, ['addGiB']);
  const size = `+${V.checkSizeGiB(input.addGiB)}G`;
  const { path, hw } = await read(api, node, type, vmid);
  if (!hw.disks.some((d) => d.key === key)) fail('NOT_FOUND');
  const r = await api.put(`${path}/resize`, { disk: key, size });
  return { key, upid: typeof r === 'string' && V.UPID.test(r) ? r : null };
}

/** Détache un disque : le volume est conservé en `unusedN`. */
export async function detachDisk(api, node, type, vmid, key) {
  const { path, cfg, hw } = await read(api, node, type, vmid);
  const disk = hw.disks.find((d) => d.key === key);
  if (!disk) fail('NOT_FOUND');
  if (disk.boot) fail('boot_disk');
  await write(api, path, cfg, { delete: key });
  return { key };
}

/** Détruit définitivement un volume déjà détaché (`unusedN`). */
export async function purgeDisk(api, node, type, vmid, key) {
  const { path, cfg, hw } = await read(api, node, type, vmid);
  if (!hw.unused.some((d) => d.key === key)) fail('NOT_FOUND');
  await write(api, path, cfg, { delete: key });
  return { key };
}

const NIC_FIELDS = ['bridge', 'vlan', 'firewall'];

/** Fusionne les champs fournis dans les propriétés d'une carte. `vlan: null` retire le VLAN. */
export function nicValue(type, current, input) {
  const p = parseProps(current);
  if (type === 'qemu') {
    const [model = 'virtio'] = p.keys();
    const next = input.model === undefined ? model : V.checkOne(V.NIC_MODELS, input.model);
    const mac = p.get(model) ?? null;
    p.delete(model);
    const rest = [...p];
    p.clear(); p.set(next, mac);
    for (const [k, v] of rest) p.set(k, v);
  }
  if (input.bridge !== undefined) p.set('bridge', V.checkBridge(input.bridge));
  if (input.vlan === null) p.delete('tag'); else if (input.vlan !== undefined) p.set('tag', String(V.checkVlan(input.vlan)));
  if (input.firewall !== undefined) p.set('firewall', V.checkBool(input.firewall) ? '1' : '0');
  if (type === 'lxc' && input.ip !== undefined) {
    const { ip, gw } = V.ipParts(input.ip, input.gw);
    p.set('ip', ip);
    if (gw) p.set('gw', gw); else p.delete('gw');
  } else if (input.gw !== undefined) fail('invalid_input');
  return joinProps(p);
}

/** Modifie `netN` (ou l'ajoute si `key` est absent). */
export async function setNic(api, node, type, vmid, key, input) {
  V.checkType(type);
  V.onlyKeys(input, [...NIC_FIELDS, ...(type === 'lxc' ? ['ip', 'gw'] : ['model'])]);
  if (!Object.keys(input).length) fail('invalid_input');
  if (key !== null && !NET_KEY.test(key)) fail('invalid_input');
  if (key === null && input.bridge === undefined) fail('invalid_input');
  const { path, cfg, hw } = await read(api, node, type, vmid);
  if (key !== null && !hw.nics.some((n) => n.key === key)) fail('NOT_FOUND');
  const target = key ?? freeSlot(cfg, 'net', 32);
  const index = target.slice(3);
  const current = key !== null ? cfg[key] : type === 'lxc' ? `name=eth${index},type=veth` : 'virtio';
  await write(api, path, cfg, { [target]: nicValue(type, current, input) });
  return { key: target };
}

export async function removeNic(api, node, type, vmid, key) {
  const { path, cfg, hw } = await read(api, node, type, vmid);
  if (!hw.nics.some((n) => n.key === key)) fail('NOT_FOUND');
  await write(api, path, cfg, { delete: key });
  return { key };
}

/** Insère (ou éjecte avec `volume: null`) une image ISO dans le lecteur CD d'une VM. */
export async function setCdrom(api, node, type, vmid, input) {
  if (type !== 'qemu') fail('invalid_input');
  V.onlyKeys(input, ['volume']);
  const volume = input.volume === null || input.volume === '' ? 'none' : V.checkIso(input.volume);
  const { path, cfg, hw } = await read(api, node, type, vmid);
  const key = hw.cdrom?.key ?? ['ide2', 'ide0', 'ide3', 'sata5'].find((k) => cfg[k] === undefined) ?? fail('no_free_slot');
  await write(api, path, cfg, { [key]: `${volume},media=cdrom` });
  return { key };
}
