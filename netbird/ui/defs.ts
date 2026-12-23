// Description d'affichage et de saisie des ressources NetBird (les droits réels sont appliqués par le serveur).
import type { TFunction } from 'i18next';
import type { Field, Value } from './components/Fields';

// Réponses brutes de l'API NetBird : forme variable selon la ressource.
export type Item = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export interface Lists { groups: Item[]; peers: Item[] }
type Values = Record<string, Value>;

export interface Def {
  resource: string;
  ops: ('create' | 'update' | 'replace' | 'remove')[];
  /** Champ de la réponse de création affiché une seule fois. */
  secret?: string;
  detail?: (item: Item, lists: Lists, t: TFunction) => string;
  fields?: (lists: Lists) => Field[];
  fromItem?: (item: Item | null) => Values;
  toBody?: (v: Values, item: Item | null) => unknown;
  canEdit?: (item: Item) => boolean;
}

const s = (v: Value | undefined) => String(v ?? '').trim();
const list = (v: Value | undefined) => (Array.isArray(v) ? v : []);
const csv = (v: Value | undefined) => s(v).split(/[\s,]+/).filter(Boolean);
const ids = (x: unknown) => (Array.isArray(x) ? x.map((g) => String(typeof g === 'string' ? g : (g as Item).id)) : []);
const names = (x: unknown, pool: Item[]) => ids(x).map((id) => pool.find((p) => p.id === id)?.name ?? id).join(', ');
const opts = (pool: Item[]) => pool.map((p) => ({ value: String(p.id), label: String(p.name) }));
const ROLES = ['admin', 'user', 'auditor', 'network_admin', 'billing_admin'];
const PROTOCOLS = ['all', 'tcp', 'udp', 'icmp'];
const plain = (values: string[]) => values.map((value) => ({ value, label: value }));
const json = (v: Value | undefined) => { try { return JSON.parse(s(v) || '{}'); } catch { throw new Error('invalid_json'); } };

const peers: Def = {
  resource: 'peers', ops: ['update', 'remove'],
  detail: (p, _l, t) => [t(p.connected ? 'online' : 'offline'), p.ip, p.os, p.version, p.groups?.map((g: Item) => g.name).join(', '), p.approvalRequired ? t('pending') : ''].filter(Boolean).join(' · '),
  fields: () => [{ key: 'name', type: 'text', required: true }, { key: 'ssh_enabled', type: 'bool' }, { key: 'login_expiration_enabled', type: 'bool' }, { key: 'inactivity_expiration_enabled', type: 'bool' }, { key: 'approve', type: 'bool' }],
  fromItem: (p) => ({ name: p?.name ?? '', ssh_enabled: p?.raw?.ssh_enabled === true, login_expiration_enabled: p?.raw?.login_expiration_enabled === true, inactivity_expiration_enabled: p?.raw?.inactivity_expiration_enabled === true, approve: false }),
  toBody: (v) => ({ name: s(v.name), ssh_enabled: v.ssh_enabled === true, login_expiration_enabled: v.login_expiration_enabled === true, inactivity_expiration_enabled: v.inactivity_expiration_enabled === true, ...(v.approve === true ? { approval_required: false } : {}) }),
};

const groups: Def = {
  resource: 'groups', ops: ['create', 'update', 'remove'],
  detail: (g, _l, t) => t('peerCount', { count: g.peers?.length ?? 0 }),
  fields: (l) => [{ key: 'name', type: 'text', required: true }, { key: 'peers', type: 'multi', options: opts(l.peers) }],
  fromItem: (g) => ({ name: g?.name ?? '', peers: ids(g?.peers) }),
  // Les ressources déjà rattachées sont renvoyées telles quelles, sinon l'API les retirerait.
  toBody: (v, g) => ({ name: s(v.name), peers: list(v.peers), ...(g?.resources?.length ? { resources: g.resources.map((r: Item) => ({ id: r.id, type: r.type })) } : {}) }),
};

const setupKeys: Def = {
  resource: 'setup-keys', ops: ['create', 'update', 'remove'], secret: 'key',
  detail: (k, l) => [k.type, k.state, names(k.auto_groups, l.groups), k.expires?.slice(0, 10)].filter(Boolean).join(' · '),
  fields: (l) => [
    { key: 'name', type: 'text', required: true, on: 'create' }, { key: 'type', type: 'select', options: plain(['one-off', 'reusable']), required: true, on: 'create' },
    { key: 'expires_days', type: 'number', required: true, on: 'create' }, { key: 'usage_limit', type: 'number', on: 'create' }, { key: 'ephemeral', type: 'bool', on: 'create' },
    { key: 'auto_groups', type: 'multi', options: opts(l.groups) }, { key: 'revoked', type: 'bool', on: 'update' },
  ],
  fromItem: (k) => ({ name: '', type: 'one-off', expires_days: '7', usage_limit: '0', ephemeral: false, auto_groups: ids(k?.auto_groups), revoked: k?.revoked === true }),
  toBody: (v, k) => (k ? { revoked: v.revoked === true, auto_groups: list(v.auto_groups) }
    : { name: s(v.name), type: s(v.type), expires_in: Number(v.expires_days) * 86_400, usage_limit: Number(v.usage_limit) || 0, ephemeral: v.ephemeral === true, auto_groups: list(v.auto_groups) }),
};

const policies: Def = {
  resource: 'policies', ops: ['create', 'update', 'remove'],
  // Le formulaire ne sait écrire qu'une règle entre groupes : les politiques plus riches restent en lecture seule.
  canEdit: (p) => p.rules?.length === 1 && !p.rules[0].sourceResource?.id && !p.rules[0].destinationResource?.id && !p.rules[0].port_ranges?.length,
  detail: (p, _l, t) => [t(p.enabled ? 'enabled' : 'disabled'), ...(p.rules ?? []).map((r: Item) => `${(r.sources ?? []).map((g: Item) => g.name).join(',')} ${r.bidirectional ? '↔' : '→'} ${(r.destinations ?? []).map((g: Item) => g.name).join(',')} (${r.protocol}${r.ports?.length ? `:${r.ports.join(',')}` : ''})`)].join(' · '),
  fields: (l) => [
    { key: 'name', type: 'text', required: true }, { key: 'enabled', type: 'bool' }, { key: 'sources', type: 'multi', options: opts(l.groups) }, { key: 'destinations', type: 'multi', options: opts(l.groups) },
    { key: 'protocol', type: 'select', options: plain(PROTOCOLS), required: true }, { key: 'ports', type: 'text' }, { key: 'bidirectional', type: 'bool' },
    { key: 'posture', type: 'text' },
  ],
  fromItem: (p) => ({ name: p?.name ?? '', enabled: p?.enabled ?? true, sources: ids(p?.rules?.[0]?.sources), destinations: ids(p?.rules?.[0]?.destinations), protocol: p?.rules?.[0]?.protocol ?? 'all', ports: (p?.rules?.[0]?.ports ?? []).join(', '), bidirectional: p?.rules?.[0]?.bidirectional ?? true, posture: ids(p?.source_posture_checks).join(', ') }),
  toBody: (v) => ({
    name: s(v.name), enabled: v.enabled === true, source_posture_checks: csv(v.posture),
    rules: [{ name: s(v.name), enabled: true, action: 'accept', bidirectional: v.bidirectional === true, protocol: s(v.protocol), sources: list(v.sources), destinations: list(v.destinations), ...(csv(v.ports).length && ['tcp', 'udp'].includes(s(v.protocol)) ? { ports: csv(v.ports) } : {}) }],
  }),
};

const posture: Def = {
  resource: 'posture-checks', ops: ['create', 'update', 'remove'],
  detail: (p) => [p.id, Object.keys(p.checks ?? {}).join(', ')].join(' · '),
  fields: () => [{ key: 'name', type: 'text', required: true }, { key: 'description', type: 'text' }, { key: 'checks', type: 'area' }],
  fromItem: (p) => ({ name: p?.name ?? '', description: p?.description ?? '', checks: JSON.stringify(p?.checks ?? {}, null, 2) }),
  toBody: (v) => ({ name: s(v.name), description: s(v.description), checks: json(v.checks) }),
};

export const networks: Def = {
  resource: 'networks', ops: ['create', 'update', 'remove'],
  detail: (n, _l, t) => [n.description, t('peerCount', { count: n.routing_peers_count ?? 0 })].filter(Boolean).join(' · '),
  fields: () => [{ key: 'name', type: 'text', required: true }, { key: 'description', type: 'text' }],
  fromItem: (n) => ({ name: n?.name ?? '', description: n?.description ?? '' }),
  toBody: (v) => ({ name: s(v.name), description: s(v.description) }),
};

export const resources: Def = {
  resource: 'resources', ops: ['create', 'update', 'remove'],
  detail: (r) => [r.address, r.groups?.map((g: Item) => g.name).join(', ')].filter(Boolean).join(' · '),
  fields: (l) => [{ key: 'name', type: 'text', required: true }, { key: 'address', type: 'text', required: true }, { key: 'groups', type: 'multi', options: opts(l.groups) }, { key: 'enabled', type: 'bool' }],
  fromItem: (r) => ({ name: r?.name ?? '', address: r?.address ?? '', groups: ids(r?.groups), enabled: r?.enabled ?? true }),
  toBody: (v) => ({ name: s(v.name), address: s(v.address), groups: list(v.groups), enabled: v.enabled === true }),
};

export const routers: Def = {
  resource: 'routers', ops: ['create', 'update', 'remove'],
  detail: (r, l) => [l.peers.find((p) => p.id === r.peer)?.name ?? names(r.peer_groups, l.groups), `metric ${r.metric}`, r.masquerade ? 'NAT' : ''].filter(Boolean).join(' · '),
  fields: (l) => [{ key: 'peer', type: 'select', options: opts(l.peers) }, { key: 'peer_groups', type: 'multi', options: opts(l.groups) }, { key: 'metric', type: 'number', required: true }, { key: 'masquerade', type: 'bool' }, { key: 'enabled', type: 'bool' }],
  fromItem: (r) => ({ peer: r?.peer ?? '', peer_groups: ids(r?.peer_groups), metric: String(r?.metric ?? 100), masquerade: r?.masquerade ?? true, enabled: r?.enabled ?? true }),
  toBody: (v) => ({ ...(s(v.peer) ? { peer: s(v.peer) } : { peer_groups: list(v.peer_groups) }), metric: Number(v.metric), masquerade: v.masquerade === true, enabled: v.enabled === true }),
};

const nameservers: Def = {
  resource: 'nameservers', ops: ['create', 'update', 'remove'],
  detail: (n, l) => [n.nameservers?.map((x: Item) => `${x.ip}:${x.port}`).join(', '), n.domains?.join(', '), names(n.groups, l.groups)].filter(Boolean).join(' · '),
  fields: (l) => [{ key: 'name', type: 'text', required: true }, { key: 'description', type: 'text' }, { key: 'servers', type: 'text', required: true }, { key: 'domains', type: 'text' }, { key: 'groups', type: 'multi', options: opts(l.groups) }, { key: 'primary', type: 'bool' }, { key: 'search_domains_enabled', type: 'bool' }, { key: 'enabled', type: 'bool' }],
  fromItem: (n) => ({ name: n?.name ?? '', description: n?.description ?? '', servers: (n?.nameservers ?? []).map((x: Item) => `${x.ip}:${x.port}`).join(', '), domains: (n?.domains ?? []).join(', '), groups: ids(n?.groups), primary: n?.primary ?? true, search_domains_enabled: n?.search_domains_enabled === true, enabled: n?.enabled ?? true }),
  toBody: (v) => ({
    name: s(v.name), description: s(v.description), domains: csv(v.domains), groups: list(v.groups), primary: v.primary === true, search_domains_enabled: v.search_domains_enabled === true, enabled: v.enabled === true,
    nameservers: csv(v.servers).map((x) => { const [ip, port] = x.split(':'); return { ip, ns_type: 'udp', port: Number(port) || 53 }; }),
  }),
};

const dnsSettings: Def = {
  resource: 'dns-settings', ops: ['replace'],
  detail: (d, l, t) => `${t('fields.disabled_management_groups')} : ${names(d.disabled_management_groups ?? d.items?.disabled_management_groups, l.groups) || '—'}`,
  fields: (l) => [{ key: 'disabled_management_groups', type: 'multi', options: opts(l.groups) }],
  fromItem: (d) => ({ disabled_management_groups: ids(d?.disabled_management_groups ?? d?.items?.disabled_management_groups) }),
  toBody: (v) => ({ disabled_management_groups: list(v.disabled_management_groups) }),
};

const users: Def = {
  resource: 'users', ops: ['create', 'update', 'remove'],
  detail: (u, l) => [u.email, u.role, u.status, u.is_service_user ? 'service' : '', names(u.auto_groups, l.groups)].filter(Boolean).join(' · '),
  fields: (l) => [{ key: 'email', type: 'text', on: 'create' }, { key: 'name', type: 'text', on: 'create' }, { key: 'role', type: 'select', options: plain(ROLES), required: true }, { key: 'auto_groups', type: 'multi', options: opts(l.groups) }, { key: 'is_service_user', type: 'bool', on: 'create' }, { key: 'is_blocked', type: 'bool', on: 'update' }],
  fromItem: (u) => ({ email: '', name: '', role: u?.role ?? 'user', auto_groups: ids(u?.auto_groups), is_service_user: false, is_blocked: u?.is_blocked === true }),
  toBody: (v, u) => (u ? { role: s(v.role), auto_groups: list(v.auto_groups), is_blocked: v.is_blocked === true }
    : { ...(s(v.email) ? { email: s(v.email) } : {}), ...(s(v.name) ? { name: s(v.name) } : {}), role: s(v.role), auto_groups: list(v.auto_groups), is_service_user: v.is_service_user === true }),
};

const invites: Def = {
  resource: 'invites', ops: ['create', 'remove'], secret: 'invite_token',
  detail: (i) => [i.email, i.role, i.expires_at?.slice(0, 10)].filter(Boolean).join(' · '),
  fields: (l) => [{ key: 'email', type: 'text', required: true }, { key: 'name', type: 'text', required: true }, { key: 'role', type: 'select', options: plain(ROLES), required: true }, { key: 'auto_groups', type: 'multi', options: opts(l.groups) }],
  fromItem: () => ({ email: '', name: '', role: 'user', auto_groups: [] }),
  toBody: (v) => ({ email: s(v.email), name: s(v.name), role: s(v.role), auto_groups: list(v.auto_groups) }),
};

export const tokens: Def = {
  resource: 'tokens', ops: ['create', 'remove'], secret: 'plain_token',
  detail: (k) => [k.expiration_date?.slice(0, 10), k.last_used?.slice(0, 10)].filter(Boolean).join(' · '),
  fields: () => [{ key: 'name', type: 'text', required: true }, { key: 'expires_days', type: 'number', required: true }],
  fromItem: () => ({ name: '', expires_days: '90' }),
  toBody: (v) => ({ name: s(v.name), expires_in: Number(v.expires_days) }),
};

export const events: Def = {
  resource: 'events', ops: [],
  detail: (e) => [e.timestamp?.slice(0, 19).replace('T', ' '), e.initiator_email].filter(Boolean).join(' · '),
};

export const TABS = { peers: [peers], access: [groups, setupKeys, policies, posture], dns: [nameservers, dnsSettings], users: [users, invites], audit: [events] };
