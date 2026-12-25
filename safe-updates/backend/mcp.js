// Outils MCP : les droits de l'appelant (modules, rôle, utilisateur) sont transmis à chaque outil orchestré.
const principalOf = (ctx) => {
  const p = ctx.principal ?? {};
  return { actor: 'mcp', modules: p.modules ?? [], ...(p.role ? { role: p.role } : {}), ...(p.userId ? { userId: p.userId } : {}) };
};
const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code ?? 'error'); } };

export const listTargets = (_args, ctx) => guard(async () => ({ targets: await ctx.runner.visibleTargets(principalOf(ctx)) }));

export const getRun = (args, ctx) => guard(async () => {
  const p = principalOf(ctx);
  return args.runId ? ctx.runner.getRun(p, args.runId) : { runs: await ctx.runner.listRuns(p, 10) };
});

export const startUpdate = (args, ctx) => guard(async () => {
  if (ctx.principal?.role === 'viewer') throw Object.assign(new Error('x'), { code: 'FORBIDDEN' });
  const { run } = await ctx.runner.start(principalOf(ctx), args, 'mcp');
  return { runId: run._id, status: run.status, note: 'Runs in the background. Follow it with safe_updates_get_run.' };
});
