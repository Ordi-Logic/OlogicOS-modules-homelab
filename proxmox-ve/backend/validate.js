// Validation des entrées avant tout appel Proxmox : tout ce qui part dans un chemin d'API ou un corps est contrôlé ici.
import { isIPv4 } from 'node:net';
import { ProxError } from './client.js';

export const NODE = /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
export const SNAPNAME = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
export const STORAGE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const UPID = /^UPID:[A-Za-z0-9._:@!-]{1,300}$/;
const TAG = /^[A-Za-z0-9_.-]{1,32}$/;

export const TYPES = ['qemu', 'lxc'];
export const POWER_ACTIONS = ['start', 'shutdown', 'stop', 'reboot', 'suspend', 'resume'];
export const MCP_POWER_ACTIONS = ['start', 'shutdown', 'stop', 'reboot'];
export const BACKUP_MODES = ['snapshot', 'suspend', 'stop'];
export const BACKUP_COMPRESS = ['0', 'gzip', 'lzo', 'zstd'];

const bad = () => new ProxError('invalid_input');

export function checkNode(v) { if (typeof v !== 'string' || !NODE.test(v)) throw bad(); return v; }
export function checkType(v) { if (!TYPES.includes(v)) throw bad(); return v; }
export function checkVmid(v) {
  const n = typeof v === 'string' && /^\d{1,9}$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || n < 100 || n > 999_999_999) throw bad();
  return n;
}
export function checkSnapName(v) { if (typeof v !== 'string' || !SNAPNAME.test(v) || v === 'current') throw bad(); return v; }
export function checkStorage(v) { if (typeof v !== 'string' || !STORAGE.test(v)) throw bad(); return v; }
export function checkUpid(v) { if (typeof v !== 'string' || !UPID.test(v)) throw bad(); return v; }
export function checkPackageName(v) { if (typeof v !== 'string' || !/^[a-z0-9][a-z0-9+.-]{0,127}$/.test(v)) throw bad(); return v; }
export function checkAction(type, v) {
  if (!POWER_ACTIONS.includes(v)) throw bad();
  if (type === 'lxc' && (v === 'suspend' || v === 'resume')) throw bad(); // pas de pause pour LXC
  return v;
}

/** Chemin de base d'un invité : `nodes/<node>/<type>/<vmid>` (composants validés puis encodés). */
export function guestPath(node, type, vmid) {
  return `nodes/${encodeURIComponent(checkNode(node))}/${checkType(type)}/${checkVmid(vmid)}`;
}

/** Tags : tableau ou chaîne `a;b` → liste normalisée, séparée par `;`. */
export function normTags(v) {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[;,\s]+/) : null;
  if (!list) throw bad();
  const clean = [...new Set(list.map((x) => String(x).trim()).filter(Boolean))];
  if (clean.length > 20 || clean.some((x) => !TAG.test(x))) throw bad();
  return clean.join(';');
}

const intIn = (v, min, max) => { if (!Number.isInteger(v) || v < min || v > max) throw bad(); return v; };

// ── Valeurs recomposées en chaînes PVE « k=v,k=v » : aucune ne doit pouvoir contenir « , » ou « = » ────
const HOSTNAME = /^(?=.{1,63}$)[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$/;
const BRIDGE = /^[A-Za-z][A-Za-z0-9_.-]{0,31}$/;
const ISO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}:iso\/[A-Za-z0-9][A-Za-z0-9._+-]{0,200}\.(iso|img)$/i;
const TEMPLATE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}:vztmpl\/[A-Za-z0-9][A-Za-z0-9._+-]{0,200}\.tar(\.(gz|xz|zst|bz2))?$/i;
const MOUNT = /^(\/[A-Za-z0-9_.-]+)+$/;
const CIUSER = /^[a-z_][a-z0-9_-]{0,31}$/;
const SSH_KEY = /^(ssh-(rsa|ed25519|dss)|ecdsa-sha2-nistp(256|384|521)|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com) [A-Za-z0-9+/=]+( [^\r\n]{0,200})?$/;

export const DISK_BUSES = ['scsi', 'virtio', 'sata'];
export const BUS_SLOTS = { scsi: 31, virtio: 16, sata: 6, ide: 4 };
export const NIC_MODELS = ['virtio', 'e1000', 'rtl8139', 'vmxnet3'];
export const OS_TYPES = ['l26', 'l24', 'win11', 'win10', 'win8', 'win7', 'solaris', 'other'];
export const BIOS = ['seabios', 'ovmf'];

const match = (re, v) => { if (typeof v !== 'string' || !re.test(v)) throw bad(); return v; };
export const checkHostname = (v) => match(HOSTNAME, v);
export const checkBridge = (v) => match(BRIDGE, v);
export const checkIso = (v) => match(ISO, v);
export const checkTemplate = (v) => match(TEMPLATE, v);
export const checkCiUser = (v) => match(CIUSER, v);
export const checkOne = (list, v) => { if (!list.includes(v)) throw bad(); return v; };
export const checkBool = (v) => { if (typeof v !== 'boolean') throw bad(); return v; };
export const checkInt = (v, min, max) => intIn(v, min, max);
export const checkSizeGiB = (v) => intIn(v, 1, 131_072);
export const checkVlan = (v) => intIn(v, 1, 4094);
export function checkMountPath(v) {
  match(MOUNT, v);
  if (v.length > 200 || v.split('/').some((p) => p === '.' || p === '..')) throw bad();
  return v;
}
export function checkPassword(v) {
  if (typeof v !== 'string' || v.length < 5 || v.length > 128 || /[\x00-\x1f\x7f]/.test(v)) throw bad();
  return v;
}
export function checkSshKeys(v) {
  if (typeof v !== 'string' || v.length > 8192) throw bad();
  const lines = v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.some((l) => !SSH_KEY.test(l))) throw bad();
  return lines.join('\n');
}
function checkCidr(v) {
  const m = /^([0-9.]{7,15})\/(\d{1,2})$/.exec(typeof v === 'string' ? v : '');
  if (!m || !isIPv4(m[1]) || Number(m[2]) > 32) throw bad();
  return v;
}
/** `ip` = 'dhcp' ou CIDR IPv4 ; la passerelle n'a de sens qu'avec une adresse fixe. */
export function ipParts(ip, gw) {
  if (ip !== 'dhcp') checkCidr(ip);
  if (gw === undefined || gw === null || gw === '') return { ip };
  if (ip === 'dhcp' || !isIPv4(gw)) throw bad();
  return { ip, gw };
}

/** Rejette tout objet portant une clé hors liste blanche. */
export function onlyKeys(input, allowed) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw bad();
  if (Object.keys(input).some((k) => !allowed.includes(k))) throw bad();
  return input;
}

export function checkDescription(v) { if (typeof v !== 'string' || v.length > 2048) throw bad(); return v; }

/** Corps de PUT /config : liste blanche stricte (aucune clé libre, pas de `delete`). */
export function buildConfig(type, input) {
  const common = ['name', 'cores', 'memory', 'onboot', 'tags', 'description'];
  onlyKeys(input, [...common, ...(type === 'lxc' ? ['swap'] : ['sockets', 'ciuser', 'cipassword', 'sshKeys', 'ip', 'gw'])]);
  const body = {};
  for (const [k, v] of Object.entries(input)) {
    switch (k) {
      case 'name': body[type === 'lxc' ? 'hostname' : 'name'] = checkHostname(v); break;
      case 'cores': body.cores = intIn(v, 1, 512); break;
      case 'sockets': body.sockets = intIn(v, 1, 16); break;
      case 'memory': body.memory = intIn(v, 16, 4_194_304); break; // MiB
      case 'swap': body.swap = intIn(v, 0, 4_194_304); break;
      case 'onboot': body.onboot = checkBool(v) ? 1 : 0; break;
      case 'tags': body.tags = normTags(v); break;
      case 'description': body.description = checkDescription(v); break;
      case 'ciuser': body.ciuser = checkCiUser(v); break;
      case 'cipassword': body.cipassword = checkPassword(v); break;
      case 'sshKeys': body.sshkeys = encodeURIComponent(checkSshKeys(v)); break; // PVE attend `sshkeys` encodé URL
      default: break; // ip / gw : traités ensemble ci-dessous
    }
  }
  if (input.ip !== undefined) { const p = ipParts(input.ip, input.gw); body.ipconfig0 = p.gw ? `ip=${p.ip},gw=${p.gw}` : `ip=${p.ip}`; } else if (input.gw !== undefined) throw bad();
  if (!Object.keys(body).length) throw bad();
  return body;
}

export function buildVzdump({ vmid, storage, mode = 'snapshot', compress = 'zstd' }) {
  if (!BACKUP_MODES.includes(mode) || !BACKUP_COMPRESS.includes(String(compress))) throw bad();
  return { vmid: String(checkVmid(vmid)), storage: checkStorage(storage), mode, compress: String(compress) };
}

export function checkText(v, max = 255) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > max || /[\r\n]/.test(v)) throw bad();
  return v;
}
