// Zones géographiques d'un téléphone (géorepérage) : entrée et sortie évaluées à chaque nouvelle position.
import { newSecret } from './store.js';

export const MAX_ZONES = 10;
export const zones = (ctx) => ctx.db.collection('zones');
const fail = (code, statusCode) => Object.assign(new Error(code), { code, statusCode });

/** Distance en mètres (haversine). */
export function distance(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Nouvel état « dans la zone » par zone et transitions. Une position imprécise ne conclut rien ; la sortie exige de dépasser
 * le rayon d'une marge (la précision), pour ne pas osciller au bord. Premier passage : état noté, sans événement.
 */
export function evaluate(list, position, previous = {}) {
  const state = {};
  const changes = [];
  for (const z of list) {
    const was = previous[z.zid];
    if (position.accuracy > Math.max(z.radius, 100)) { if (was !== undefined) state[z.zid] = was; continue; }
    const d = distance(z, position);
    const inside = was ? d <= z.radius + Math.max(position.accuracy, 25) : d <= z.radius;
    state[z.zid] = inside;
    if (was !== undefined && was !== inside) changes.push({ zone: z.name, inside });
  }
  return { state, changes };
}

export const listZones = async (ctx, instanceId) => (await zones(ctx).find({ instanceId }).toArray())
  .map((z) => ({ id: z.zid, name: z.name, lat: z.lat, lon: z.lon, radius: z.radius }));

export async function replaceZones(ctx, instanceId, list) {
  if (list.length > MAX_ZONES) throw fail('TOO_MANY_ZONES', 400);
  await zones(ctx).deleteMany({ instanceId });
  for (const z of list) {
    await zones(ctx).insertOne({ instanceId, zid: z.id || newSecret(9), name: z.name.trim().slice(0, 60), lat: z.lat, lon: z.lon, radius: z.radius });
  }
  return listZones(ctx, instanceId);
}
