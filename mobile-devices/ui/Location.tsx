import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, HudPanel, inputClass, useAuthRole } from '@ologicos/sdk';
import { API } from './useDevice';
import { MapView } from './MapView';
import type { Point } from './geo';

interface Fix extends Point { at: string; accuracy: number }
interface LocationData { shared: boolean; position: Fix | null; wifi: { ssid: string | null; ip: string | null } | null; track: Fix[] }
export interface Zone extends Point { id?: string; name: string; radius: number }

/** Position, trajet et zones d'un téléphone (propriétaire et admins). `refreshKey` : dernière communication reçue. */
export function Location({ instanceId, refreshKey }: { instanceId: string; refreshKey?: string | null }) {
  const { t, i18n } = useTranslation('mod:mobile-devices');
  const canAct = useAuthRole(['admin', 'operator']);
  const [data, setData] = useState<LocationData | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [hours, setHours] = useState(24);
  const [center, setCenter] = useState<Point | null>(null);
  const [attribution, setAttribution] = useState('');
  const [name, setName] = useState('');
  const [radius, setRadius] = useState(150);
  const [status, setStatus] = useState<string | null>(null);
  const base = `${API}/instances/${instanceId}`;

  const load = useCallback(() => apiFetch<LocationData>(`${base}/location?hours=${hours}`).then((d) => {
    setData(d);
    setCenter((c) => c ?? d.position);
  }).catch(() => setStatus('location.failed')), [base, hours]);
  useEffect(() => { void load(); }, [load, refreshKey]);
  useEffect(() => { apiFetch<{ zones: Zone[] }>(`${base}/zones`).then((r) => setZones(r.zones)).catch(() => {}); }, [base]);
  useEffect(() => { apiFetch<{ attribution: string }>(`${API}/map`).then((r) => setAttribution(r.attribution)).catch(() => {}); }, []);

  const circles = useMemo(() => zones.map((z) => ({ lat: z.lat, lon: z.lon, radius: z.radius, label: z.name })), [zones]);
  const run = async (action: () => Promise<unknown>, done: string) => {
    setStatus(null);
    try { await action(); setStatus(done); } catch { setStatus('location.failed'); }
  };
  const save = (list: Zone[]) => run(async () => {
    setZones((await apiFetch<{ zones: Zone[] }>(`${base}/zones`, { method: 'PUT', json: { zones: list } })).zones);
    setName('');
  }, 'location.zonesSaved');
  const locate = () => run(() => apiFetch(`${base}/locate`, { method: 'POST' }), 'location.asked');
  const erase = () => run(async () => { await apiFetch(`${base}/location`, { method: 'DELETE' }); await load(); }, 'location.erased');

  if (!data) return status ? <p role="alert" className="text-sm text-hud-danger">{t(status)}</p> : null;
  const here = data.position;
  return (
    <HudPanel title={t('location.title')}>
      <div className="flex flex-col gap-3 text-sm">
        {!data.shared && <p className="text-hud-warn">{t('location.notShared')}</p>}
        <p className="text-hud-muted">
          {here ? t('location.last', { time: new Date(here.at).toLocaleString(i18n.language), accuracy: Math.round(here.accuracy) }) : t('location.none')}
          {data.wifi?.ssid ? ` · ${data.wifi.ssid}` : ''}{data.wifi?.ip ? ` · ${data.wifi.ip}` : ''}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {canAct && <Button variant="primary" onClick={() => void locate()}>{t('location.locate')}</Button>}
          <select className={inputClass} aria-label={t('location.range')} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {[24, 168, 720].map((h) => <option key={h} value={h}>{t(`location.last${h}`)}</option>)}
          </select>
          {here && <Button onClick={() => setCenter({ lat: here.lat, lon: here.lon })}>{t('location.recenter')}</Button>}
          {canAct && <Button onClick={() => void erase()}>{t('location.erase')}</Button>}
        </div>
        {center && <MapView center={center} onCenter={setCenter} position={here} track={data.track} zones={circles} attribution={attribution} />}
        <p className="hud-label">{t('location.zones')}</p>
        {zones.length === 0 && <p className="text-hud-muted">{t('location.noZone')}</p>}
        <ul className="flex flex-col gap-1">
          {zones.map((z, i) => (
            <li key={z.id} className="flex items-center justify-between gap-2">
              <button type="button" className="truncate text-left text-hud-primary underline" onClick={() => setCenter({ lat: z.lat, lon: z.lon })}>{z.name}</button>
              <span className="text-hud-muted">{t('location.metres', { value: z.radius })}</span>
              {canAct && <Button onClick={() => void save(zones.filter((_, n) => n !== i))}>{t('location.remove')}</Button>}
            </li>
          ))}
        </ul>
        {canAct && center && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1"><span className="hud-label">{t('location.zoneName')}</span>
              <input className={inputClass} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
            <label className="flex flex-col gap-1"><span className="hud-label">{t('location.radius')}</span>
              <input className={inputClass} type="number" min={50} max={100000} value={radius} onChange={(e) => setRadius(Number(e.target.value))} /></label>
            <Button disabled={!name.trim() || radius < 50 || zones.length >= 10} onClick={() => void save([...zones, { name: name.trim(), lat: center.lat, lon: center.lon, radius }])}>
              {t('location.addZone')}
            </Button>
          </div>
        )}
        {status && <p role="status" className="text-hud-muted">{t(status)}</p>}
      </div>
    </HudPanel>
  );
}
