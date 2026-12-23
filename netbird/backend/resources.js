// Ressources de l'API NetBird pilotables : chemin, schéma d'écriture et droits. Une seule table sert les routes HTTP et les outils MCP.
import { NbError, assertId } from './validate.js';

const s = (max = 255) => ({ type: 'string', maxLength: max });
const b = { type: 'boolean' };
const int = (min, max) => ({ type: 'integer', minimum: min, maximum: max });
const ids = { type: 'array', maxItems: 500, items: s(64) };
const strs = (max = 200) => ({ type: 'array', maxItems: max, items: s(255) });
const resourceRef = { type: 'object', required: ['id', 'type'], additionalProperties: false, properties: { id: s(64), type: s(20) } };
const obj = (required, properties) => ({ type: 'object', required, additionalProperties: false, properties });

const rule = obj(['name', 'enabled', 'action', 'bidirectional', 'protocol'], {
  id: s(64), name: s(), description: s(1000), enabled: b, action: { enum: ['accept', 'drop'] }, bidirectional: b,
  protocol: { enum: ['all', 'tcp', 'udp', 'icmp', 'netbird-ssh'] }, ports: strs(100),
  port_ranges: { type: 'array', maxItems: 50, items: obj(['start', 'end'], { start: int(1, 65535), end: int(1, 65535) }) },
  sources: ids, destinations: ids, sourceResource: resourceRef, destinationResource: resourceRef, authorized_groups: { type: 'object' },
});

/**
 * `ops` : opérations permises. `admin` : réservé au rôle admin (comptes, jetons). `secret` : champ de la réponse de création
 * montré une seule fois à l'interface et JAMAIS à l'IA.
 */
export const RESOURCES = {
  peers: {
    path: 'peers', ops: ['list', 'update', 'remove'],
    update: obj(['name', 'ssh_enabled', 'login_expiration_enabled', 'inactivity_expiration_enabled'], { name: s(), ssh_enabled: b, login_expiration_enabled: b, inactivity_expiration_enabled: b, approval_required: b, ip: s(45), ipv6: s(45) }),
  },
  groups: { path: 'groups', ops: ['list', 'create', 'update', 'remove'], create: obj(['name'], { name: s(), peers: ids, resources: { type: 'array', maxItems: 500, items: resourceRef } }) },
  'setup-keys': {
    path: 'setup-keys', ops: ['list', 'create', 'update', 'remove'], secret: 'key',
    create: obj(['name', 'type', 'expires_in', 'auto_groups', 'usage_limit'], { name: s(), type: { enum: ['one-off', 'reusable'] }, expires_in: int(86_400, 31_536_000), auto_groups: ids, usage_limit: int(0, 100_000), ephemeral: b, allow_extra_dns_labels: b }),
    update: obj(['revoked', 'auto_groups'], { revoked: b, auto_groups: ids }),
  },
  policies: {
    path: 'policies', ops: ['list', 'create', 'update', 'remove'],
    create: obj(['name', 'enabled', 'rules'], { name: s(), description: s(1000), enabled: b, source_posture_checks: ids, rules: { type: 'array', minItems: 1, maxItems: 50, items: rule } }),
  },
  networks: { path: 'networks', ops: ['list', 'create', 'update', 'remove'], create: obj(['name'], { name: s(), description: s(1000) }) },
  resources: {
    path: 'networks/:parent/resources', parent: true, ops: ['list', 'create', 'update', 'remove'],
    create: obj(['name', 'address', 'enabled', 'groups'], { name: s(), description: s(1000), address: s(255), enabled: b, groups: ids }),
  },
  routers: {
    path: 'networks/:parent/routers', parent: true, ops: ['list', 'create', 'update', 'remove'],
    create: obj(['metric', 'masquerade', 'enabled'], { peer: s(64), peer_groups: ids, metric: int(1, 9999), masquerade: b, enabled: b }),
  },
  nameservers: {
    path: 'dns/nameservers', ops: ['list', 'create', 'update', 'remove'],
    create: obj(['name', 'description', 'nameservers', 'enabled', 'groups', 'primary', 'domains', 'search_domains_enabled'], {
      name: s(40), description: s(1000), enabled: b, groups: ids, primary: b, domains: strs(), search_domains_enabled: b,
      nameservers: { type: 'array', minItems: 1, maxItems: 3, items: obj(['ip', 'ns_type', 'port'], { ip: s(45), ns_type: { enum: ['udp'] }, port: int(1, 65535) }) },
    }),
  },
  'dns-settings': { path: 'dns/settings', ops: ['list', 'replace'], single: true, update: obj(['disabled_management_groups'], { disabled_management_groups: ids }) },
  'posture-checks': { path: 'posture-checks', ops: ['list', 'create', 'update', 'remove'], create: obj(['name', 'description'], { name: s(), description: s(1000), checks: { type: 'object' } }) },
  users: {
    path: 'users', ops: ['list', 'create', 'update', 'remove'], admin: true,
    create: obj(['role', 'auto_groups', 'is_service_user'], { email: s(), name: s(), role: { enum: ['admin', 'user', 'auditor', 'network_admin', 'billing_admin'] }, auto_groups: ids, is_service_user: b }),
    update: obj(['role', 'auto_groups', 'is_blocked'], { role: { enum: ['owner', 'admin', 'user', 'auditor', 'network_admin', 'billing_admin'] }, auto_groups: ids, is_blocked: b }),
  },
  invites: {
    path: 'users/invites', ops: ['list', 'create', 'remove'], admin: true, secret: 'invite_token',
    create: obj(['email', 'name', 'role', 'auto_groups'], { email: s(), name: s(), role: { enum: ['admin', 'user', 'auditor', 'network_admin', 'billing_admin'] }, auto_groups: ids, expires_in: int(3600, 2_592_000) }),
  },
  tokens: { path: 'users/:parent/tokens', parent: true, ops: ['list', 'create', 'remove'], admin: true, secret: 'plain_token', create: obj(['name', 'expires_in'], { name: s(40), expires_in: int(1, 365) }) },
  events: { path: 'events/audit', ops: ['list'], admin: true },
};

export function resourcePath(name, { parent, id } = {}) {
  const def = RESOURCES[name];
  if (!def) throw new NbError('invalid_resource');
  let path = def.path;
  if (def.parent) path = path.replace(':parent', assertId(parent));
  return id === undefined ? path : `${path}/${assertId(id)}`;
}

/** Opération générique sur une ressource. → corps de la réponse NetBird (`null` pour une suppression). */
export async function operate(api, name, op, { parent, id, data } = {}) {
  const def = RESOURCES[name];
  if (!def?.ops.includes(op)) throw new NbError('invalid_operation');
  if (op === 'list') return api.get(resourcePath(name, { parent }));
  if (op === 'create') return api.call('POST', resourcePath(name, { parent }), { json: data });
  if (op === 'replace') return api.call('PUT', resourcePath(name, { parent }), { json: data });
  if (op === 'update') return api.call('PUT', resourcePath(name, { parent, id }), { json: data });
  await api.call('DELETE', resourcePath(name, { parent, id }));
  return null;
}

/** Retire le secret d'une réponse de création (réponses destinées à l'IA ou au journal). */
export function redacted(name, body) {
  const key = RESOURCES[name]?.secret;
  if (!key || !body || typeof body !== 'object') return body;
  const { [key]: _secret, ...rest } = body;
  return rest;
}
