// ctx.instance est résolu et autorisé par le cœur (secrets déchiffrés, jamais renvoyés). Erreurs : codes seulement.
import * as S from './service.js';
import { load } from './state.js';
import { runDdns } from './ddns.js';

const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code ?? 'error'); } };
const api = (ctx) => S.adapterFor(ctx.instance, ctx, { signal: ctx.signal });
const user = (ctx) => (ctx.principal?.id ? String(ctx.principal.id) : 'mcp');
const change = (op) => ({ zone, ...input }, ctx) => guard(() => S.changeRecord(ctx.instance, ctx, api(ctx), user(ctx), op, zone, input));

export const getStatus = (_a, ctx) => guard(async () => {
  if (!(await load(ctx, ctx.instance.id, 'snapshot'))) await S.collect(ctx.instance, ctx, { signal: ctx.signal, force: true });
  const { provider, snapshot } = await S.status(ctx.instance, ctx);
  return {
    instanceId: ctx.instance.id, name: ctx.instance.name, provider: provider?.id, status: snapshot?.status ?? 'unknown', error: snapshot?.error ?? null,
    zones: (snapshot?.zones ?? []).map((z) => z.name), domains: snapshot?.domains ?? [], ddns: snapshot?.ddns ?? null,
  };
});
export const listZones = (_a, ctx) => guard(async () => ({ instanceId: ctx.instance.id, zones: (await api(ctx).listZones()).map((z) => ({ name: z.name, nameServers: z.nameServers })) }));
export const listRecords = (a, ctx) => guard(async () => {
  const r = await S.listRecords(api(ctx), a.zone);
  const records = r.records.filter((x) => (!a.type || x.type === a.type) && (!a.name || x.name.includes(a.name.toLowerCase())));
  return { instanceId: ctx.instance.id, zone: r.zone, count: records.length, records: records.slice(0, a.limit ?? 100) };
});
export const createRecord = change('create');
export const updateRecord = change('update');
export const deleteRecord = change('delete');
export const getDdnsStatus = (_a, ctx) => guard(async () => ({ enabled: ctx.instance.config.ddnsEnabled === true, ...(await runDdns(ctx.instance, ctx, api(ctx), { dryRun: true })) }));
export const runDdnsNow = (_a, ctx) => guard(async () => ({ ok: true, ...(await S.runDdnsNow(ctx.instance, ctx, api(ctx), user(ctx))) }));
