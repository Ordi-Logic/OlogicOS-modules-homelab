import { createRunner } from './run.js';
import { createRoutes } from './routes.js';
import * as mcp from './mcp.js';

export async function register(ctx) {
  const runner = createRunner(ctx);
  ctx.runner = runner; // repris par les outils MCP (le cœur copie ctx)
  await runner.markInterrupted();
  createRoutes(ctx, runner);
  return { mcp };
}
