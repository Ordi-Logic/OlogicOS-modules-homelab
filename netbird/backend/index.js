import { createRoutes } from './routes.js';
import { forget } from './state.js';
import { forgetDeploy } from './deploy.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';

export async function register(ctx) {
  await createRoutes(ctx);
  return { jobs, mcp, onInstanceRemoved: (id) => { forget(id); forgetDeploy(id); } };
}
