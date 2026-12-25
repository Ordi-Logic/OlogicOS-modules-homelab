// Routes montées sous /api/modules/safe-updates (JWT exigé par le cœur). Lecture : tous ; lancement : admin/operator ;
// retour arrière et suppression d'instantané : admin. La visibilité des instances est vérifiée par le runner.
const str = (max = 128) => ({ type: 'string', minLength: 1, maxLength: max });
const params = { type: 'object', required: ['id'], properties: { id: str(64) } };
const NOT_FOUND = ['TARGET_NOT_FOUND', 'RUN_NOT_FOUND', 'GUEST_NOT_FOUND'];
const BAD = ['invalid_scope'];

/** Erreur → réponse HTTP : un code, jamais un message brut. */
export function toHttp(e) {
  if (!e?.code) throw e;
  const statusCode = NOT_FOUND.includes(e.code) ? 404 : BAD.includes(e.code) ? 400 : 409;
  return Object.assign(new Error(e.code), { statusCode, ...(e.code === 'NAME_MISMATCH' ? { details: e.detail } : {}) });
}

export const principalOf = (req) => {
  const u = req.currentUser ?? {};
  const modules = u.role === 'admin' || u.allowedModules === '*' || u.allowedModules === undefined ? ['*'] : u.allowedModules;
  return { actor: u.username ?? 'user', userId: String(u._id ?? u.id ?? ''), role: u.role, modules };
};

export function createRoutes(ctx, runner) {
  const { router } = ctx;
  const act = { preHandler: router.requireRole('admin', 'operator') };
  const admin = { preHandler: router.requireRole('admin') };
  const wrap = (fn) => async (req) => { try { return await fn(req, principalOf(req)); } catch (e) { throw toHttp(e); } };

  router.get('/targets', wrap(async (_req, p) => ({ targets: await runner.visibleTargets(p) })));
  router.post('/targets', { ...act, schema: { body: { type: 'object', additionalProperties: false, required: ['proxmoxInstanceId', 'linuxInstanceId', 'node', 'type', 'vmid'], properties: {
    proxmoxInstanceId: str(64), linuxInstanceId: str(64), node: str(64), type: { type: 'string', enum: ['qemu', 'lxc'] }, vmid: { type: 'integer', minimum: 100 }, confirmMismatch: { type: 'boolean' },
  } } } }, async (req, reply) => {
    try { return await runner.createTarget(principalOf(req), req.body); } catch (e) {
      // Le nom différent n'est pas une impasse : l'interface demande une confirmation.
      if (e.code === 'NAME_MISMATCH') return reply.code(409).send({ error: e.code, message: e.code, details: e.detail });
      throw toHttp(e);
    }
  });
  router.delete('/targets/:id', { ...act, schema: { params } }, wrap(async (req, p) => { await runner.removeTarget(p, req.params.id); return { ok: true }; }));

  router.get('/runs', wrap(async (_req, p) => ({ runs: await runner.listRuns(p) })));
  router.post('/runs', { ...act, schema: { body: { type: 'object', additionalProperties: false, required: ['targetId', 'scope'], properties: {
    targetId: str(64), scope: { type: 'string', enum: ['security', 'all'] }, reboot: { type: 'boolean' },
  } } } }, wrap(async (req, p) => (await runner.start(p, req.body, p.actor)).run));
  router.post('/runs/:id/rollback', { ...admin, schema: { params } }, wrap(async (req, p) => (await runner.startRollback(p, req.params.id)).run));
  router.delete('/runs/:id/snapshot', { ...admin, schema: { params } }, wrap(async (req, p) => runner.deleteSnapshot(p, req.params.id)));
}
