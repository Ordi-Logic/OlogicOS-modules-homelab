import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiDownload, Button } from '@ologicos/sdk';
import { API } from './useDevice';
import { pixelsPerMetre, project, TILE, unproject, type Point } from './geo';

export interface Circle extends Point { radius: number; label?: string }

const cache = new Map<string, Promise<ImageBitmap | null>>();
/** Tuiles relayées par le serveur, dessinées sur canvas (la CSP de la console reste inchangée). */
function tile(z: number, x: number, y: number) {
  const key = `${z}/${x}/${y}`;
  let p = cache.get(key);
  if (!p) {
    p = apiDownload(`${API}/tiles/${key}`).then((r) => createImageBitmap(r.blob)).catch(() => { cache.delete(key); return null; });
    cache.set(key, p);
    if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  }
  return p;
}

interface Props { center: Point; onCenter: (p: Point) => void; position: (Point & { accuracy: number }) | null; track: Point[]; zones: Circle[]; attribution: string }

export function MapView({ center, onCenter, position, track, zones, attribution }: Props) {
  const { t } = useTranslation('mod:mobile-devices');
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(15);
  const [width, setWidth] = useState(600);
  const drag = useRef<{ x: number; y: number; origin: [number, number] } | null>(null);
  const height = 320;

  useEffect(() => {
    const el = canvas.current?.parentElement;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth || 600));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return undefined;
    let alive = true;
    const color = getComputedStyle(el).color; // jeton du thème porté par la classe
    const [cx, cy] = project(center, zoom);
    const left = cx - width / 2;
    const top = cy - height / 2;
    const at = (p: Point): [number, number] => { const [x, y] = project(p, zoom); return [x - left, y - top]; };
    const n = 2 ** zoom;
    const wanted: { x: number; y: number }[] = [];
    for (let x = Math.floor(left / TILE); x <= Math.floor((left + width) / TILE); x += 1) {
      for (let y = Math.max(0, Math.floor(top / TILE)); y <= Math.min(n - 1, Math.floor((top + height) / TILE)); y += 1) wanted.push({ x, y });
    }
    const images = new Map<string, ImageBitmap>();
    const circle = (p: Point, radius: number, label?: string) => {
      const [x, y] = at(p);
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2, radius * pixelsPerMetre(p.lat, zoom)), 0, 2 * Math.PI);
      ctx.globalAlpha = 0.15; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      if (label) ctx.fillText(label, x + 4, y - 4);
    };
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (const { x, y } of wanted) {
        const image = images.get(`${x}/${y}`);
        if (image) ctx.drawImage(image, x * TILE - left, y * TILE - top, TILE, TILE);
      }
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2; ctx.font = '12px sans-serif';
      for (const z of zones) circle(z, z.radius, z.label);
      if (track.length > 1) {
        ctx.beginPath();
        track.forEach((p, i) => { const [x, y] = at(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.stroke();
      }
      if (position) {
        circle(position, position.accuracy);
        const [x, y] = at(position);
        ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.fill();
      }
      // Repère du centre : là où une nouvelle zone sera créée.
      ctx.beginPath();
      ctx.moveTo(width / 2 - 8, height / 2); ctx.lineTo(width / 2 + 8, height / 2);
      ctx.moveTo(width / 2, height / 2 - 8); ctx.lineTo(width / 2, height / 2 + 8);
      ctx.stroke();
    };
    draw();
    for (const { x, y } of wanted) {
      void tile(zoom, ((x % n) + n) % n, y).then((image) => { if (alive && image) { images.set(`${x}/${y}`, image); draw(); } });
    }
    return () => { alive = false; };
  }, [center, zoom, width, position, track, zones]);

  const down = (e: PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, origin: project(center, zoom) };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (d) onCenter(unproject(d.origin[0] - (e.clientX - d.x), d.origin[1] - (e.clientY - d.y), zoom));
  };
  return (
    <div className="relative w-full overflow-hidden rounded-md border border-hud-border">
      <canvas
        ref={canvas} width={width} height={height} role="img" aria-label={t('location.map')}
        className="block cursor-grab touch-none bg-hud-surface text-hud-primary"
        onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
      />
      <div className="absolute right-2 top-2 flex flex-col gap-1">
        <Button aria-label={t('location.zoomIn')} onClick={() => setZoom((z) => Math.min(19, z + 1))}>+</Button>
        <Button aria-label={t('location.zoomOut')} onClick={() => setZoom((z) => Math.max(2, z - 1))}>−</Button>
      </div>
      <p className="absolute bottom-0 right-0 bg-hud-surface px-1 text-xs text-hud-muted">{attribution}</p>
    </div>
  );
}
