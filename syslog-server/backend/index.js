import { createRoutes } from './routes.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';
import { runtime } from './state.js';
import { registerLive } from './live.js';

// ctx = { moduleId, router, db, events, listeners, realtime, getInstance, logger, … }
export async function register(ctx) {
  const live = runtime.init(ctx);
  await runtime.ensureIndexes().catch((e) => ctx.logger.warn?.({ code: e?.code }, 'Syslog : index non créés'));
  registerLive(ctx, live);
  await createRoutes(ctx, runtime);
  // Arrêt du serveur : les connexions TCP syslog sont permanentes, il faut les fermer et vider la file d'écriture.
  ctx.router.addHook?.('onClose', async () => { await runtime.stop(); });
  return {
    jobs, mcp,
    onInstanceDisabled: (id) => runtime.release(id),
    onInstanceRemoved: (id) => runtime.release(id, { forget: true }),
  };
}
