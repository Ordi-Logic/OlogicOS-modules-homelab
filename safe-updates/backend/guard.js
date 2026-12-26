// Une machine préparée ne se met pas à jour en direct : le cœur refuse ces outils à tout autre appelant que ce module.
export const GUARDED = ['linux_host_monitor_apply_security_updates', 'linux_host_monitor_apply_all_updates'];

export function protectTargets(ctx) {
  ctx.mcp.guard?.({
    tools: GUARDED,
    async check({ instanceId }) {
      const found = await ctx.db.collection('targets').find({ linuxInstanceId: instanceId }).toArray();
      if (!found.length) return null;
      // Une cible dont le cluster Proxmox a été supprimé n'est plus utilisable (ni retirable) : elle ne bloque plus.
      const clusters = new Set((await ctx.instancesIndex.list({ moduleId: 'proxmox-ve' })).map((i) => i.instanceId));
      const t = found.find((x) => clusters.has(x.proxmoxInstanceId));
      if (!t) return null;
      return { message: `Mise à jour directe refusée : cette machine est préparée pour une mise à jour encadrée. Utiliser safe_updates_start avec targetId "${t._id}" (instantané préalable, vérification de santé).` };
    },
  });
}
