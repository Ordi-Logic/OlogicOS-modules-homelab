import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, HudPanel, inputClass, useAuthRole } from '@ologicos/sdk';
import { API } from './useDevice';
import type { Point } from './geo';
import type { DeviceLocation, Zone } from './useLocations';

interface Props {
  instanceId: string;
  location: DeviceLocation | undefined;
  /** Centre de la carte commune : là où une nouvelle zone est créée. */
  center: Point | null;
  onCenter: (p: Point) => void;
  onZones: (zones: Zone[]) => void;
  onReload: () => Promise<void>;
}

/** Position et zones d'un téléphone (propriétaire et admins) ; la carte est commune (`MapPanel`). */
export function Location({ instanceId, location, center, onCenter, onZones, onReload }: Props) {
  const { t, i18n } = useTranslation('mod:mobile-devices');
  const canAct = useAuthRole(['admin', 'operator']);
  const [name, setName] = useState('');
  const [radius, setRadius] = useState(150);
  const [status, setStatus] = useState<string | null>(null);
  const base = `${API}/instances/${instanceId}`;

  const run = async (action: () => Promise<unknown>, done: string) => {
    setStatus(null);
    try { await action(); setStatus(done); } catch { setStatus('location.failed'); }
  };
  const save = (list: Zone[]) => run(async () => {
    onZones((await apiFetch<{ zones: Zone[] }>(`${base}/zones`, { method: 'PUT', json: { zones: list } })).zones);
    setName('');
  }, 'location.zonesSaved');
  const locate = () => run(() => apiFetch(`${base}/locate`, { method: 'POST' }), 'location.asked');
  const erase = () => run(async () => { await apiFetch(`${base}/location`, { method: 'DELETE' }); await onReload(); }, 'location.erased');

  const data = location?.data;
  const zones = location?.zones ?? [];
  const here = data?.position;
  return (
    <HudPanel title={t('location.title')} collapsible defaultOpen={false}>
      <div className="flex flex-col gap-3 text-sm">
        {location?.failed && <p role="alert" className="text-hud-danger">{t('location.failed')}</p>}
        {data && !data.shared && <p className="text-hud-warn">{t('location.notShared')}</p>}
        {data && (
          <p className="text-hud-muted">
            {here ? t('location.last', { time: new Date(here.at).toLocaleString(i18n.language), accuracy: Math.round(here.accuracy) }) : t('location.none')}
            {data.wifi?.ssid ? ` · ${data.wifi.ssid}` : ''}{data.wifi?.ip ? ` · ${data.wifi.ip}` : ''}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {canAct && <Button variant="primary" onClick={() => void locate()}>{t('location.locate')}</Button>}
          {here && <Button onClick={() => onCenter({ lat: here.lat, lon: here.lon })}>{t('location.recenter')}</Button>}
          {canAct && <Button onClick={() => void erase()}>{t('location.erase')}</Button>}
        </div>
        <p className="hud-label">{t('location.zones')}</p>
        {zones.length === 0 && <p className="text-hud-muted">{t('location.noZone')}</p>}
        <ul className="flex flex-col gap-1">
          {zones.map((z, i) => (
            <li key={z.id} className="flex items-center justify-between gap-2">
              <button type="button" className="truncate text-left text-hud-primary underline" onClick={() => onCenter({ lat: z.lat, lon: z.lon })}>{z.name}</button>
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
