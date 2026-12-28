import { deviceOf, snapshot } from './store.js';
import { sendRing, sendMessage } from './commands.js';

// ctx.instance est déjà résolu et autorisé en lecture par le cœur ; agir sur le téléphone exige d'en être le propriétaire ou admin.
export function createTools(hub) {
  return {
    async getStatus(_args, ctx) {
      return { instanceId: ctx.instance.id, name: ctx.instance.name, reachable: hub.connected(ctx.instance.id), ...snapshot(await deviceOf(ctx, ctx.instance.id)) };
    },
    ring: (_args, ctx) => sendRing(ctx, hub, ctx.instance, ctx.principal),
    message: (args, ctx) => sendMessage(ctx, hub, ctx.instance, ctx.principal, args.text),
  };
}
