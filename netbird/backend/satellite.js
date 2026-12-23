// Assistants « satellites » : uniquement des objets NetBird (groupes, politiques, réseaux). Rien n'est modifié dans le cœur.
import { NbError, SATELLITE_PORT, assertCidr, assertId } from './validate.js';
import { operate } from './resources.js';

export const MASTER_GROUP = 'ologicos-master';
export const SATELLITE_GROUP = 'ologicos-satellites';
const POLICY = 'ologicos-satellites-to-master';

async function ensureGroup(api, groups, name) {
  const found = groups.find((g) => g.name === name);
  if (found) return found;
  const created = await operate(api, 'groups', 'create', { data: { name } });
  groups.push(created);
  return created;
}

const accept = (name, source, destination, extra) => ({ name, enabled: true, rules: [{ name, enabled: true, action: 'accept', bidirectional: false, sources: [source], destinations: [destination], ...extra }] });

/** Satellite → OlogicOS : groupes + politique TCP à sens unique, puis URL du maître à saisir dans « Nouveau jeton ». */
export async function prepareMasterAccess(api, { port = SATELLITE_PORT } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new NbError('invalid_input');
  const groups = await operate(api, 'groups', 'list');
  const master = await ensureGroup(api, groups, MASTER_GROUP);
  const satellites = await ensureGroup(api, groups, SATELLITE_GROUP);
  const policies = await operate(api, 'policies', 'list');
  if (!policies.some((p) => p.name === POLICY)) await operate(api, 'policies', 'create', { data: accept(POLICY, satellites.id, master.id, { protocol: 'tcp', ports: [String(port)] }) });
  const peers = await operate(api, 'peers', 'list');
  return {
    masterGroupId: master.id, satelliteGroupId: satellites.id, port,
    masterUrls: peers.filter((p) => (p.groups ?? []).some((g) => g.id === master.id)).map((p) => ({ peer: p.name, url: `https://${p.ip}:${port}` })),
  };
}

/** OlogicOS → LAN d'un site : réseau, ressource CIDR, passerelle (pair du site) et politique depuis le maître. */
export async function createSiteGateway(api, { name, peerId, cidr }) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9 ._-]{1,40}$/.test(name)) throw new NbError('invalid_input');
  assertId(peerId); assertCidr(cidr);
  const networks = await operate(api, 'networks', 'list');
  if (networks.some((n) => n.name === name)) throw new NbError('CONFLICT');
  const groups = await operate(api, 'groups', 'list');
  const master = await ensureGroup(api, groups, MASTER_GROUP);
  const lan = await ensureGroup(api, groups, `${name}-lan`);
  const network = await operate(api, 'networks', 'create', { data: { name, description: 'OlogicOS' } });
  await operate(api, 'resources', 'create', { parent: network.id, data: { name: `${name} LAN`, address: cidr, enabled: true, groups: [lan.id] } });
  await operate(api, 'routers', 'create', { parent: network.id, data: { peer: peerId, metric: 100, masquerade: true, enabled: true } });
  await operate(api, 'policies', 'create', { data: accept(`ologicos-master-to-${name}`, master.id, lan.id, { protocol: 'all' }) });
  return { networkId: network.id, masterGroupId: master.id };
}
