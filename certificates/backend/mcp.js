// ctx.instance est résolu et autorisé par le cœur. Erreurs : codes seulement ; aucune clé privée en sortie.
import * as S from './service.js';
import { codeOf } from './errors.js';

const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(codeOf(e)); } };
const userOf = (p) => (p?.userId ? { id: String(p.userId), role: p.role ?? 'operator', allowedModules: p.modules ?? '*' } : null);
const status = (instance, certs) => ({ instanceId: instance.id, name: instance.name, kind: instance.config.kind, certificates: certs });

export const list = (_a, ctx) => guard(async () => status(ctx.instance, await S.list(ctx, ctx.instance)));
export const getStatus = (_a, ctx) => guard(async () => {
  const certs = await S.list(ctx, ctx.instance);
  return {
    instanceId: ctx.instance.id, name: ctx.instance.name, kind: ctx.instance.config.kind, total: certs.length,
    failed: certs.filter((c) => c.status === 'failed').map((c) => ({ name: c.names[0], error: c.error })),
    waitingManual: certs.filter((c) => c.status === 'manual').map((c) => ({ name: c.names[0], records: c.manualRecords })),
    nextExpiry: certs.map((c) => c.notAfter).filter(Boolean).sort()[0] ?? null,
  };
});
export const issue = (a, ctx) => guard(() => S.create(ctx, ctx.instance, a, userOf(ctx.principal)));
export const renew = (a, ctx) => guard(() => S.renew(ctx, ctx.instance, a.certId));
export const remove = (a, ctx) => guard(() => S.remove(ctx, ctx.instance, a.certId));
