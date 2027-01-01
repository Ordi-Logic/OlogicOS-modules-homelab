import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, useInstances } from '@ologicos/sdk';
import { fit, type Point } from '../geo';
import { MAP_HEIGHT, MapView, type Layer } from '../MapView';
import { API, useDevice } from '../useDevice';
import { useLocations } from '../useLocations';

const COLORS = ['text-hud-primary', 'text-hud-accent', 'text-hud-ok', 'text-hud-warn', 'text-hud-danger'];
const HOURS = 24;

/** `seen` : dernière communication d'un téléphone géré ; `null` s'il ne l'est pas ; `undefined` tant qu'on l'ignore. */
function Loader({ id, onSeen }: { id: string; onSeen: (id: string, seen: string | null) => void }) {
  const { state, error } = useDevice(id);
  const seen = state ? (state.paired && state.canManage ? state.lastSeenAt ?? '' : null) : error ? null : undefined;
  useEffect(() => { if (seen !== undefined) onSeen(id, seen); }, [id, seen, onSeen]);
  return null;
}

/** Dernière position et zones des appareils choisis sur une seule carte. */
export default function FleetMap({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:mobile-devices');
  const { data = [] } = useInstances('mobile-devices');
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  const [states, setStates] = useState<Record<string, string | null>>({});
  const [manual, setManual] = useState<{ center: Point; zoom: number } | null>(null);
  const [width, setWidth] = useState(600);
  const [attribution, setAttribution] = useState('');
  const onSeen = useCallback((id: string, value: string | null) => setStates((all) => (all[id] === value ? all : { ...all, [id]: value })), []);
  const keys = useMemo(() => Object.fromEntries(Object.entries(states).filter((e): e is [string, string] => e[1] !== null)), [states]);
  const { byId } = useLocations(keys, HOURS);
  useEffect(() => { apiFetch<{ attribution: string }>(`${API}/map`).then((r) => setAttribution(r.attribution)).catch(() => {}); }, []);

  const colorKey = data.map((d) => d.id).join();
  const listKey = list.map((d) => `${d.id}:${d.name}`).join();
  const layers = useMemo<Layer[]>(() => list.flatMap((d) => {
    const location = byId[d.id];
    if (!(d.id in keys) || !location?.data?.shared) return [];
    return [{
      id: d.id, name: d.name, color: COLORS[colorKey.split(',').indexOf(d.id) % COLORS.length]!, position: location.data.position, track: [],
      zones: location.zones.map((z) => ({ lat: z.lat, lon: z.lon, radius: z.radius, label: z.name })),
    }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [listKey, colorKey, byId, keys]);
  const auto = useMemo(() => {
    const positions = layers.flatMap((l) => (l.position ? [l.position] : []));
    return fit(positions.length ? positions : layers.flatMap((l) => l.zones), width, MAP_HEIGHT);
  }, [layers, width]);
  const view = manual ?? auto;

  if (!list.length) return <p className="p-3 text-sm text-hud-muted">{t('empty')}</p>;
  // Non géré, partage coupé, ou aucune position encore reçue.
  const settled = list.every((d) => states[d.id] === null || byId[d.id]?.data || byId[d.id]?.failed);
  const hidden = list.filter((d) => !layers.find((l) => l.id === d.id)?.position).length;
  return (
    <div className="widget-nodrag flex h-full flex-col gap-2 overflow-auto p-3 text-sm" data-testid="mobile-map">
      {list.map((d) => <Loader key={d.id} id={d.id} onSeen={onSeen} />)}
      {view
        ? <MapView center={view.center} zoom={view.zoom} onView={(center, zoom) => setManual({ center, zoom })} onWidth={setWidth} layers={layers} attribution={attribution} />
        : <p className="text-hud-muted">{settled ? t('location.none') : t('widget.loading')}</p>}
      {settled && hidden > 0 && <p className="text-xs text-hud-muted">{t('widget.notShown', { count: hidden })}</p>}
    </div>
  );
}
