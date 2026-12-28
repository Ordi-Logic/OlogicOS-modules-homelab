import { ObjectId } from 'mongodb';
import { readConfig, TRANSPORTS } from './config.js';
import { canSee } from './live.js';
import { cleanRule } from './rules.js';
import { RANGE_KEYS } from './search.js';

// Routes montées sous /api/modules/syslog-server (JWT exigé par le cœur). Mutations : admin/operator ; instance invisible = 404.
const MAX_RULES = 100;
const id = { type: 'string', minLength: 1, maxLength: 64 };
const params = (extra = {}) => ({ params: { type: 'object', required: ['id', ...Object.keys(extra)], properties: { id, ...extra } } });
const str = (max) => ({ type: 'string', maxLength: max });
const ruleBody = {
  type: 'object', additionalProperties: false, required: ['name'],
  properties: { name: str(80), enabled: { type: 'boolean' }, maxSeverity: { type: 'integer' }, source: str(64), app: str(48), contains: str(200), fwAction: str(8), threshold: { type: 'integer' }, windowSec: { type: 'integer' }, cooldownSec: { type: 'integer' } },
};

export async function createRoutes(ctx, runtime) {
  const { router } = ctx;
  const act = router.requireRole('admin', 'operator');
  const canAct = (req) => ['admin', 'operator'].includes(req.currentUser?.role);

  const instanceOf = async (req, reply) => {
    try { const inst = await ctx.getInstance(req.params.id); if (inst && canSee(req.currentUser, inst)) return inst; } catch { /* 404 */ }
    reply.code(404).send({ error: 'NOT_FOUND' });
    return null;
  };
  // Un viewer ne déclenche jamais l'ouverture d'un port : c'est le job `sync` ou un opérateur.
  const stateOf = async (req, inst) => runtime.get(inst.id) ?? (canAct(req) && inst.enabled !== false ? runtime.apply(inst) : null);
  const failed = (reply, e) => {
    const code = typeof e?.code === 'string' ? e.code : null;
    if (code !== 'INVALID_INPUT' && code !== 'TIMEOUT') throw e;
    return reply.code(code === 'TIMEOUT' ? 504 : 400).send({ error: code });
  };

  router.get('/instances/:id/status', { schema: params() }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    const st = await stateOf(req, inst);
    return st?.cfg ? runtime.status(st) : { instanceId: String(inst.id), name: inst.name, state: 'unknown', issues: [], transports: [], sources: [], perMinute: 0, received: 0, rejected: 0, dropped: 0 };
  });

  router.post('/instances/:id/apply', { preHandler: act, schema: params() }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    if (inst.enabled === false) return reply.code(409).send({ error: 'DISABLED' });
    return runtime.status(await runtime.apply(inst));
  });

  const q = str(200);
  router.get('/instances/:id/messages', {
    schema: {
      ...params(),
      querystring: { type: 'object', additionalProperties: false, properties: { range: { enum: RANGE_KEYS }, from: str(40), to: str(40), severity: str(2), source: str(64), app: str(48), q, action: str(8), src: str(45), dst: str(45), dport: str(5), limit: { type: 'integer', minimum: 1, maximum: 500 }, cursor: str(48) } },
    },
  }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    try { return await runtime.search(inst.id, req.query); } catch (e) { return failed(reply, e); }
  });

  router.get('/instances/:id/summary', { schema: { ...params(), querystring: { type: 'object', additionalProperties: false, properties: { range: { enum: RANGE_KEYS } } } } }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    try { return await runtime.summary(inst.id, req.query.range ?? '24h'); } catch (e) { return failed(reply, e); }
  });

  /** Sources refusées (en mémoire) : adresses réservées à ceux qui peuvent les autoriser. */
  router.get('/instances/:id/rejected', { preHandler: act, schema: params() }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    const st = runtime.get(inst.id);
    return { rejected: st ? runtime.rejected(st) : [] };
  });
  router.delete('/instances/:id/rejected', { preHandler: act, schema: params() }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    const st = runtime.get(inst.id);
    if (st) runtime.clearRejected(st);
    return { ok: true };
  });

  // --- règles d'alerte ---------------------------------------------------------------------------------------------
  const rules = (inst) => ctx.db.forInstance(inst.id).collection('rules');
  const view = ({ _id, instanceId, ...r }) => ({ id: String(_id), ...r });
  const ruleId = { ruleId: { type: 'string', pattern: '^[a-f0-9]{24}$' } };

  router.get('/instances/:id/rules', { schema: params() }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    return { rules: (await rules(inst).find({}).toArray()).map(view) };
  });
  router.post('/instances/:id/rules', { preHandler: act, schema: { ...params(), body: ruleBody } }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    const { rule, error } = cleanRule(req.body);
    if (error) return reply.code(400).send({ error: `RULE_${error}` });
    if (await rules(inst).countDocuments({}) >= MAX_RULES) return reply.code(409).send({ error: 'TOO_MANY_RULES' });
    const r = await rules(inst).insertOne(rule);
    await runtime.reloadRules(inst.id);
    return reply.code(201).send({ id: String(r.insertedId) });
  });
  router.put('/instances/:id/rules/:ruleId', { preHandler: act, schema: { ...params(ruleId), body: ruleBody } }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    const { rule, error } = cleanRule(req.body);
    if (error) return reply.code(400).send({ error: `RULE_${error}` });
    const r = await rules(inst).updateOne({ _id: new ObjectId(req.params.ruleId) }, { $set: rule });
    if (!r.matchedCount) return reply.code(404).send({ error: 'NOT_FOUND' });
    await runtime.reloadRules(inst.id);
    return { ok: true };
  });
  router.delete('/instances/:id/rules/:ruleId', { preHandler: act, schema: params(ruleId) }, async (req, reply) => {
    const inst = await instanceOf(req, reply); if (!inst) return;
    const r = await rules(inst).deleteOne({ _id: new ObjectId(req.params.ruleId) });
    if (!r.deletedCount) return reply.code(404).send({ error: 'NOT_FOUND' });
    await runtime.reloadRules(inst.id);
    return { ok: true };
  });

  // --- validation d'une configuration non enregistrée --------------------------------------------------------------
  // Le nom `test-connection` fait résoudre par le cœur les liaisons au coffre choisies mais pas encore enregistrées.
  router.post('/test-connection', {
    preHandler: act, schema: { body: { type: 'object', additionalProperties: false, required: ['config'], properties: { instanceId: id, config: { type: 'object' } } } },
  }, async (req, reply) => {
    let saved = {};
    if (req.body.instanceId) {
      const inst = await instanceOf({ ...req, params: { id: req.body.instanceId }, currentUser: req.currentUser }, reply); if (!inst) return;
      saved = inst.config;
    }
    // La clé privée déjà enregistrée n'est pas renvoyée par le formulaire : reprise côté serveur, jamais retournée.
    const merged = { ...req.body.config };
    for (const k of ['certificatePem', 'privateKeyPem', 'passphrase']) if (!merged[k] || merged[k] === '********') merged[k] = saved[k];
    const { cfg, errors } = readConfig(merged);
    const problems = [...errors];
    for (const t of TRANSPORTS) {
      const { enabled, port } = cfg.transports[t];
      if (!enabled || !Number.isInteger(port) || (t === 'tls' && !cfg.certificate)) continue;
      const spec = { port, bindAddress: cfg.bindAddress, handler: () => {}, ...(t === 'tls' ? { tls: { certificate: cfg.certificate } } : {}) };
      try { ctx.listeners[t === 'udp' ? 'validateUdp' : 'validateTcp'](`${req.body.instanceId ?? '__new__'}:${t}`, spec); } catch (e) { problems.push(typeof e?.code === 'string' ? e.code : 'INVALID'); }
    }
    if (!cfg.sources.length) problems.push('NO_SOURCES');
    return { ok: problems.length === 0, problems: [...new Set(problems)] };
  });
}
