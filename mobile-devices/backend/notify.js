// Alertes et actions à traiter vers les téléphones : le cœur choisit les destinataires (comme le Web Push), le module livre à leurs appareils.
import { ownerOk } from './pairing.js';
import { devices } from './store.js';
import { compareVersions } from './release.js';

/** Première version de l'application qui affiche les demandes d'approbation. */
const MIN_APPROVAL = '0.6.0';
export const approvalAad = (ref) => `mobile-devices:approval:${ref}`;

export function alertSubscription(ctx, hub) {
  /** Appareils actifs d'un compte : `[{ dev, instanceId }]`. */
  const devicesOf = async (userId) => {
    if (!(await ownerOk(ctx, userId))) return [];
    const out = [];
    for (const dev of await devices(ctx).find({ ownerId: userId }).toArray()) {
      const instance = await ctx.getInstance(dev.instanceId).catch(() => null);
      if (instance?.enabled) out.push({ dev, instanceId: instance.id });
    }
    return out;
  };
  return {
    users: async () => [...new Set((await devices(ctx).find({}, { projection: { ownerId: 1 } }).toArray()).map((d) => d.ownerId))],
    deliver: async (userId, alert) => {
      for (const d of await devicesOf(userId)) await hub.enqueue(d.instanceId, 'alert', alert);
    },
    // Le jeton de décision reste chiffré tant qu'il attend dans la file ; le message expire avec la demande.
    deliverAction: async (userId, { moduleId, ref, token, expiresAt, title, body, actions }) => {
      for (const d of await devicesOf(userId)) {
        if (!((compareVersions(d.dev.device?.appVersion, MIN_APPROVAL) ?? -1) >= 0)) continue;
        const data = { moduleId, ref, token: ctx.crypto.encrypt(token, approvalAad(ref)), expiresAt: expiresAt.toISOString(), title, body, actions };
        await hub.enqueue(d.instanceId, 'approval', data, { expiresAt });
      }
    },
  };
}
