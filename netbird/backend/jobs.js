import { collect as run } from './collect.js';

export async function collect(instance, ctx) {
  const r = await run(instance, ctx);
  return r.skipped ? undefined : { status: r.status };
}
