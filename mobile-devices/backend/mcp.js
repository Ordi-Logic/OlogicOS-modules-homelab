import { deviceOf, snapshot } from './store.js';

// ctx.instance est déjà résolu et autorisé par le cœur.
export async function getStatus(_args, ctx) {
  return { instanceId: ctx.instance.id, name: ctx.instance.name, ...snapshot(await deviceOf(ctx, ctx.instance.id)) };
}
