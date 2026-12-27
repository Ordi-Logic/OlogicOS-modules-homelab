// getInstance résout et autorise (404 si étrangère) ; les erreurs exposées sont des codes seulement.
import * as S from './service.js';
import { CertError } from './errors.js';
import { createAcme, DIRECTORIES, newAccountKey } from './acme.js';

const str = (max = 255) => ({ type: 'string', maxLength: max });
const params = { type: 'object', required: ['id'], properties: { id: str(64) } };
const certParams = { type: 'object', required: ['id', 'certId'], properties: { id: str(64), certId: str(64) } };
const createBody = {
  type: 'object', required: ['names'], additionalProperties: false,
  properties: {
    names: { type: 'array', minItems: 1, maxItems: 50, items: str(253) }, challenge: { enum: S.CHALLENGES }, dnsModule: str(40), dnsInstanceId: str(64),
    keyType: { enum: ['ec', 'rsa'] }, days: { type: 'integer', minimum: 1, maximum: 825 }, autoRenew: { type: 'boolean' }, visibility: { enum: ['private', 'shared'] },
  },
};

export async function createRoutes(ctx) {
  const { router, getInstance } = ctx;
  const act = { preHandler: router.requireRole('admin', 'operator') };
  const userOf = (req) => ({ id: String(req.currentUser._id ?? req.currentUser.id), role: req.currentUser.role, allowedModules: req.currentUser.allowedModules ?? '*' });
  const run = (fn) => async (req) => fn(await getInstance(req.params.id), req);
  const enabled = (inst) => { if (!inst.enabled) throw new CertError('instance_disabled', 409); return inst; };

  router.get('/instances/:id/certificates', { schema: { params } }, run(async (inst) => ({ kind: inst.config.kind, certificates: await S.list(ctx, inst) })));
  router.get('/instances/:id/ca', { schema: { params } }, run(async (inst) => ({ certificatePem: await S.caCertificate(ctx, inst) })));
  router.post('/instances/:id/certificates', { schema: { params, body: createBody }, ...act }, run((inst, req) => S.create(ctx, enabled(inst), req.body, userOf(req))));
  router.post('/instances/:id/certificates/:certId/renew', { schema: { params: certParams }, ...act }, run((inst, req) => S.renew(ctx, enabled(inst), req.params.certId)));
  router.post('/instances/:id/certificates/:certId/validate', { schema: { params: certParams }, ...act }, run((inst, req) => S.validateManual(ctx, enabled(inst), req.params.certId)));
  router.put('/instances/:id/certificates/:certId', { schema: { params: certParams, body: { type: 'object', required: ['autoRenew'], additionalProperties: false, properties: { autoRenew: { type: 'boolean' } } } }, ...act },
    run((inst, req) => S.setAutoRenew(ctx, inst, req.params.certId, req.body.autoRenew)));
  router.delete('/instances/:id/certificates/:certId', { schema: { params: certParams }, ...act }, run((inst, req) => S.remove(ctx, inst, req.params.certId)));

  router.post('/test-connection', {
    preHandler: router.requireRole('admin'),
    schema: { body: { type: 'object', additionalProperties: true, properties: { kind: { enum: S.KINDS }, environment: str(20) } } },
  }, async (req) => {
    if (req.body.kind !== 'letsencrypt') return { ok: true };
    try {
      const acme = createAcme({ rest: ctx.connectors.rest, directoryUrl: DIRECTORIES[req.body.environment === 'production' ? 'production' : 'staging'], accountKeyPem: newAccountKey() });
      await acme.ping();
      return { ok: true };
    } catch (e) { return { ok: false, error: e.code ?? 'error' }; }
  });
}
