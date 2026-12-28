// Alertes OlogicOS vers les téléphones : le cœur choisit les destinataires (comme le Web Push), le module livre à leurs appareils.
import { ownerOk } from './pairing.js';
import { devices } from './store.js';

export function alertSubscription(ctx, hub) {
  return {
    users: async () => [...new Set((await devices(ctx).find({}, { projection: { ownerId: 1 } }).toArray()).map((d) => d.ownerId))],
    deliver: async (userId, alert) => {
      if (!(await ownerOk(ctx, userId))) return;
      for (const dev of await devices(ctx).find({ ownerId: userId }).toArray()) {
        const instance = await ctx.getInstance(dev.instanceId).catch(() => null);
        if (instance?.enabled) await hub.enqueue(instance.id, 'alert', alert);
      }
    },
  };
}
