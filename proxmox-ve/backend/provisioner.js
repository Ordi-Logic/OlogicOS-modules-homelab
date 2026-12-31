// Fournisseur d'hôtes pour le déploiement d'instances du cœur (`federation.hostProvision`) : crée un LXC, attend son
// adresse, et sait détruire celui qu'il a créé. Les mots de passe et clés ne sont ni journalisés ni persistés.
import { createClient, ProxError } from './client.js';
import { createOptions, createContainer, deleteGuest, waitTask } from './provision.js';
import { audit, noteAction } from './state.js';
import * as V from './validate.js';

const enc = encodeURIComponent;
const arr = (v) => (Array.isArray(v) ? v : []);
/** Seuls les modèles préparés par le déploiement (apt, systemd, sshd). */
const SUPPORTED_TEMPLATE = /:vztmpl\/(debian|ubuntu)-/;

const ipv4Of = (cidr) => {
  const ip = String(cidr ?? '').split('/')[0];
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && !ip.startsWith('127.') && !ip.startsWith('169.254.') ? ip : null;
};

/** Adresse IPv4 d'un LXC démarré (formats `inet` et `ip-addresses` de l'API). */
export function addressOf(interfaces) {
  for (const i of arr(interfaces)) {
    if (i?.name === 'lo') continue;
    const found = ipv4Of(i?.inet) ?? arr(i?.['ip-addresses']).map((a) => ipv4Of(a?.['ip-address'])).find(Boolean);
    if (found) return found;
  }
  return null;
}

export function createProvisioner(ctx, { pollMs = 2000, ipTimeoutMs = 90_000 } = {}) {
  const open = async (instanceId) => {
    const instance = await ctx.getInstance(instanceId);
    return { instance, api: createClient(instance.config, ctx) };
  };
  const pause = () => new Promise((r) => { setTimeout(r, pollMs); }); // jamais `unref` : la promesse attendue en dépend

  /** Valeurs proposées par le formulaire : nœuds en ligne, puis les listes du nœud choisi. */
  async function options(instanceId, { node } = {}) {
    const { api } = await open(instanceId);
    const nodes = arr(await api.get('nodes')).filter((n) => n.status !== 'offline').map((n) => String(n.node)).sort();
    const chosen = node ? V.checkNode(node) : nodes[0];
    if (!chosen) throw new ProxError('NOT_FOUND');
    const o = await createOptions(api, chosen);
    return { nodes, node: chosen, ...o, templates: o.templates.filter((t) => SUPPORTED_TEMPLATE.test(t)) };
  }

  /**
   * Crée et démarre le LXC. `onCreated(ref)` est appelé dès que Proxmox a accepté la demande : le cœur peut alors
   * proposer le nettoyage même si la suite échoue.
   */
  async function create(instanceId, spec, { onCreated, userId } = {}) {
    const { instance, api } = await open(instanceId);
    const { node, ip, gw, ...input } = spec;
    if (!SUPPORTED_TEMPLATE.test(String(input.ostemplate))) throw new ProxError('invalid_input');
    const label = `${node}:${input.hostname}`;
    let created;
    try {
      created = await createContainer(api, node, { ...input, ip: ip || 'dhcp', ...(gw ? { gw } : {}), unprivileged: true, nesting: true, start: true, onboot: true });
    } catch (e) {
      await audit(ctx, instance, 'lxc.deploy', label, e.code ?? 'error', userId);
      throw e;
    }
    const ref = { node, vmid: created.vmid, hostname: input.hostname };
    noteAction(instance.id, ref.vmid);
    onCreated?.(ref);
    await audit(ctx, instance, 'lxc.deploy', label, 'ok', userId);
    if (created.upid) await waitTask(api, node, created.upid);
    if (ip && ip !== 'dhcp') return { ...ref, ip: ip.split('/')[0] };
    for (const end = Date.now() + ipTimeoutMs; ;) {
      const found = addressOf(await api.get(`nodes/${enc(node)}/lxc/${ref.vmid}/interfaces`).catch(() => []));
      if (found) return { ...ref, ip: found };
      if (Date.now() >= end) throw new ProxError('no_ip');
      await pause();
    }
  }

  /** Détruit le LXC créé par un déploiement : le VMID doit toujours porter le nom d'hôte donné à la création. */
  async function destroy(instanceId, ref, { userId } = {}) {
    const { instance, api } = await open(instanceId);
    const node = V.checkNode(ref.node);
    const vmid = V.checkVmid(ref.vmid);
    const present = arr(await api.get(`nodes/${enc(node)}/lxc`)).find((g) => Number(g.vmid) === vmid);
    if (!present) return;
    if (present.name !== ref.hostname) throw new ProxError('name_mismatch');
    noteAction(instance.id, vmid);
    if (present.status !== 'stopped') await waitTask(api, node, await api.post(`${V.guestPath(node, 'lxc', vmid)}/status/stop`));
    const { upid } = await deleteGuest(api, node, 'lxc', vmid, ref.hostname);
    if (upid) await waitTask(api, node, upid);
    await audit(ctx, instance, 'lxc.deploy.cleanup', `${node}:${ref.hostname}`, 'ok', userId);
  }

  return { options, create, destroy };
}
