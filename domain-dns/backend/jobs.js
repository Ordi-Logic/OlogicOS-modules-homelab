import { collect as run } from './service.js';

// Tick fixe (30 s) ; l'espacement réel suit pollingIntervalSec de l'instance.
export async function collect(instance, ctx, { signal } = {}) {
  const r = await run(instance, ctx, { signal });
  return r.skipped ? undefined : { status: r.status };
}
