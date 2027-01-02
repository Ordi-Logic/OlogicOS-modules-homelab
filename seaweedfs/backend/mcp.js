import { runtime } from './state.js';
import { volumeSummary } from './parse.js';

/** Liste bornée pour l'IA : `total` et `truncated` signalent la coupure. */
const page = (key, items, limit) => {
  const n = Math.min(Math.max(Number(limit) || 200, 1), 2000);
  return { [key]: items.slice(0, n), total: items.length, truncated: items.length > n };
};
const cfgOf = (ctx) => runtime.cfgOf(ctx.instance);
const id = (ctx) => String(ctx.instance.id ?? ctx.instance._id);

export async function getClusterStatus(_a, ctx) {
  const snap = await runtime.snapshot(cfgOf(ctx));
  return { instanceId: id(ctx), ...snap, topology: snap.topology && { ...snap.topology, nodes: snap.topology.nodes.slice(0, 100) } };
}
export async function listVolumes(a, ctx) {
  const vols = await runtime.client.volumes(cfgOf(ctx));
  return { instanceId: id(ctx), summary: volumeSummary(vols), volumes: vols.slice(0, Math.min(Number(a?.limit) || 100, 500)) };
}
export async function listBuckets(a, ctx) { return { instanceId: id(ctx), ...page('buckets', await runtime.client.buckets(cfgOf(ctx)), a?.limit) }; }
export async function listIdentities(a, ctx) { return { instanceId: id(ctx), ...page('identities', await runtime.ops.listIdentities(cfgOf(ctx)), a?.limit) }; }
export async function createBucket(a, ctx) { return runtime.ops.createBucket(cfgOf(ctx), a?.name); }
export async function deleteBucket(a, ctx) { return runtime.ops.deleteBucket(cfgOf(ctx), a?.name); }
/** Les secrets ne sont jamais renvoyés à l'IA : seule la clé d'accès l'est. */
export async function createIdentity(a, ctx) { const r = await runtime.ops.createIdentity(cfgOf(ctx), a ?? {}); return { name: r.name, accessKey: r.accessKey, note: 'SECRET_NOT_RETURNED' }; }
export async function deleteIdentity(a, ctx) { return runtime.ops.deleteIdentity(cfgOf(ctx), a?.name); }
export async function growVolumes(a, ctx) { return runtime.ops.grow(cfgOf(ctx), a ?? {}); }
export async function vacuum(a, ctx) { return runtime.ops.vacuum(cfgOf(ctx), a?.garbageThreshold); }
export async function setReplication(a, ctx) { return runtime.ops.setReplication(cfgOf(ctx), a ?? {}); }
/** La source créée appartient à l'utilisateur pour qui l'outil agit ; sans utilisateur (clé API) : administrateurs seuls. */
export async function createFileManagerSource(a, ctx) { return runtime.ops.provisionFileManager(cfgOf(ctx), a ?? {}, ctx.principal?.userId ? { _id: ctx.principal.userId } : null); }
export async function install(a) { return runtime.installer.start(a ?? {}, null); }
export async function getInstallStatus(a) { return runtime.installer.get(a?.installId) ?? { status: 'unknown' }; }
