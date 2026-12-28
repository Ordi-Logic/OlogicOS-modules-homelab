import { createRoutes } from './routes.js';
import { ensureIndexes } from './store.js';
import { createHub } from './hub.js';
import { alertSubscription } from './notify.js';
import { createTools } from './mcp.js';
import { createTiles } from './tiles.js';
import * as jobs from './jobs.js';

export async function register(ctx) {
  await ensureIndexes(ctx);
  const hub = createHub(ctx);
  await createRoutes(ctx, hub, createTiles(ctx));
  ctx.notifications?.onAlert(alertSubscription(ctx, hub));
  // Suppression d'une instance : le cœur purge les collections du module (dont le jeton d'appareil) ; on coupe le flux ouvert.
  return {
    jobs,
    mcp: createTools(hub),
    onInstanceDisabled: (id) => hub.drop(id),
    onInstanceRemoved: (id) => hub.drop(id),
    onShutdown: () => hub.closeAll(),
  };
}
