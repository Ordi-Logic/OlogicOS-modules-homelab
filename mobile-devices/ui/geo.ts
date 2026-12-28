/** Projection Web Mercator : coordonnées ↔ pixels du « monde » au niveau de zoom donné (tuiles de 256 px). */
export const TILE = 256;
export interface Point { lat: number; lon: number }

export function project({ lat, lon }: Point, zoom: number): [number, number] {
  const size = TILE * 2 ** zoom;
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  return [((lon + 180) / 360) * size, ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * size];
}

export function unproject(x: number, y: number, zoom: number): Point {
  const size = TILE * 2 ** zoom;
  const lon = ((((x / size) * 360) % 360) + 360) % 360 - 180;
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI, lon };
}

/** Vue qui englobe tous les points (zoom 15 au plus) ; `null` sans point. */
export function fit(points: Point[], width: number, height: number, margin = 40): { center: Point; zoom: number } | null {
  if (!points.length) return null;
  for (let zoom = 15; ; zoom -= 1) {
    const xy = points.map((p) => project(p, zoom));
    const xs = xy.map(([x]) => x);
    const ys = xy.map(([, y]) => y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (zoom <= 2 || (right - left <= width - 2 * margin && bottom - top <= height - 2 * margin)) {
      return { center: unproject((left + right) / 2, (top + bottom) / 2, zoom), zoom };
    }
  }
}

/** Taille d'un mètre en pixels à cette latitude. */
export const pixelsPerMetre = (lat: number, zoom: number) => (TILE * 2 ** zoom) / (40_075_016 * Math.cos((lat * Math.PI) / 180));
