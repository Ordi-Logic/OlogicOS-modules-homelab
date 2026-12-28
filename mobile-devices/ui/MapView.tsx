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

export interface Layer {
  id: string;
  name: string;
  /** Classe de couleur du thème (`text-hud-*`). */
  color: string;
  position: (Point & { accuracy: number }) | null;
  track: Point[];
  zones: Circle[];
}

export const MAP_HEIGHT = 320;

interface Props {
  center: Point;
  zoom: number;
  onView: (center: Point, zoom: number) => void;
  onWidth: (width: number) => void;
  layers: Layer[];
  attribution: string;
}

/** Carte commune : un calque (position, trajet, zones) par téléphone, chacun de sa couleur. */
export function MapView({ center, zoom, onView, onWidth, layers, attribution }: Props) {
  const { t } = useTranslation('mod:mobile-devices');
  const canvas = useRef<HTMLCanvasElement>(null);
  const swatches = useRef(new Map<string, HTMLElement>());
  const [width, setWidth] = useState(600);
  const drag = useRef<{ x: number; y: number; origin: [number, number] } | null>(null);
  const height = MAP_HEIGHT;

  useEffect(() => {
    const el = canvas.current?.parentElement;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => { const next = el.clientWidth || 600; setWidth(next); onWidth(next); });
    observer.observe(el);
    return () => observer.disconnect();
  }, [onWidth]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return undefined;
    let alive = true;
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
      ctx.lineWidth = 2; ctx.font = '12px sans-serif';
      for (const layer of layers) {
        const swatch = swatches.current.get(layer.id);
        const color = getComputedStyle(swatch ?? el).color; // jeton du thème porté par la classe
        ctx.strokeStyle = color; ctx.fillStyle = color;
        for (const z of layer.zones) circle(z, z.radius, z.label);
        if (layer.track.length > 1) {
          ctx.beginPath();
          layer.track.forEach((p, i) => { const [x, y] = at(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
          ctx.stroke();
        }
        if (layer.position) {
          circle(layer.position, layer.position.accuracy);
          const [x, y] = at(layer.position);
          ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.fill();
          if (layers.length > 1) ctx.fillText(layer.name, x + 9, y + 4);
        }
      }
      ctx.strokeStyle = getComputedStyle(el).color;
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
  }, [center, zoom, width, layers]);

  const down = (e: PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, origin: project(center, zoom) };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (d) onView(unproject(d.origin[0] - (e.clientX - d.x), d.origin[1] - (e.clientY - d.y), zoom), zoom);
  };
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-3">
        {layers.map((layer) => (
          <li key={layer.id} className="flex items-center gap-1">
            <span ref={(node) => { if (node) swatches.current.set(layer.id, node); else swatches.current.delete(layer.id); }} aria-hidden="true" className={layer.color}>●</span>
            {layer.name}
          </li>
        ))}
      </ul>
      <div className="relative w-full overflow-hidden rounded-md border border-hud-border">
        <canvas
          ref={canvas} width={width} height={height} role="img" aria-label={t('location.map')}
          className="block cursor-grab touch-none bg-hud-surface text-hud-primary"
          onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        />
        <div className="absolute right-2 top-2 flex flex-col gap-1">
          <Button aria-label={t('location.zoomIn')} onClick={() => onView(center, Math.min(19, zoom + 1))}>+</Button>
          <Button aria-label={t('location.zoomOut')} onClick={() => onView(center, Math.max(2, zoom - 1))}>−</Button>
        </div>
        <p className="absolute bottom-0 right-0 bg-hud-surface px-1 text-xs text-hud-muted">{attribution}</p>
      </div>
    </div>
  );
}
