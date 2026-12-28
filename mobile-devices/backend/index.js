import { createRoutes } from './routes.js';
import { ensureIndexes } from './store.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';

export async function register(ctx) {
  await ensureIndexes(ctx);
  await createRoutes(ctx);
  // Suppression d'une instance : le cœur purge les collections du module (dont le jeton d'appareil).
  return { jobs, mcp };
}
