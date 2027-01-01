import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HudPanel, inputClass } from '@ologicos/sdk';
import CameraThumb from '../components/CameraThumb';
import { nameOf, stateLabel, useEntities, type Entity, type HA } from '../useHomeAssistant';

const CLASSES = ['door', 'window', 'garage_door', 'opening', 'lock', 'moisture', 'smoke', 'gas', 'carbon_monoxide', 'safety', 'tamper', 'vibration'];
const OPENABLE = new Set(['door', 'window', 'garage_door', 'opening']);
const REFRESH = [0, 10, 30, 60];
const match = (e: Entity, q: string) => !q || `${e.entityId} ${nameOf(e)} ${e.area ?? ''}`.toLowerCase().includes(q.toLowerCase());

/** Capteurs binaires critiques (alertes) et vignettes de caméras via le proxy sécurisé du backend. */
export default function Security({ instanceId, ha, q }: { instanceId: string; ha: HA; q: string }) {
  const { t } = useTranslation('mod:home-assistant');
  const bin = useEntities(instanceId, { domain: 'binary_sensor', limit: 200 }, ha.tick);
  const cams = useEntities(instanceId, { domain: 'camera', limit: 50 }, ha.tick);
  const [every, setEvery] = useState(0);
  const sensors = (bin.page?.items ?? []).map((e) => ha.view(e, bin.loadedAt)).filter((e) => CLASSES.includes(String(e.attributes.device_class)) && match(e, q));
  const alerts = sensors.filter((e) => e.state === 'on');
  const cameras = (cams.page?.items ?? []).filter((e) => match(e, q));
  return (
    <div className="flex flex-col gap-4" data-testid="ha-security">
      <HudPanel title={t('security.sensors')}>
        <p role="status" className={`mb-2 text-sm ${alerts.length ? 'text-hud-warn' : 'text-hud-ok'}`} data-testid="ha-alert-count">{alerts.length ? t('security.alertCount', { count: alerts.length }) : t('security.allClear')}</p>
        {sensors.length === 0 ? <p className="text-sm text-hud-muted">{t('security.noSensors')}</p> : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2">
            {sensors.map((e) => {
              const cls = String(e.attributes.device_class);
              const active = e.state === 'on';
              return (
                <li key={e.entityId} className={`flex items-center justify-between gap-2 rounded-md border bg-hud-surface p-2 text-sm ${active ? 'border-hud-warn' : 'border-hud-border'}`} data-testid="ha-binary" data-active={active}>
                  <span className="min-w-0"><span className="block truncate">{nameOf(e)}</span><span className="block truncate text-xs text-hud-muted">{t(`security.classes.${cls}`)}{e.area ? ` · ${e.area}` : ''}</span></span>
                  <span className={`shrink-0 text-xs font-medium ${active ? 'text-hud-warn' : 'text-hud-ok'}`}>
                    {e.state === 'unavailable' ? stateLabel(t, e) : OPENABLE.has(cls) ? t(active ? 'states.open' : 'states.closed') : active ? t('security.alert') : t('security.ok')}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </HudPanel>
      <HudPanel title={t('security.cameras')}>
        <label className="mb-2 flex items-center gap-2 text-sm"><span className="hud-label">{t('security.autoRefresh')}</span>
          <select className={`${inputClass} w-28`} value={every} onChange={(e) => setEvery(Number(e.target.value))}>
            {REFRESH.map((s) => <option key={s} value={s}>{s ? t('security.everySeconds', { count: s }) : t('security.off')}</option>)}
          </select>
        </label>
        {cameras.length === 0 ? <p className="text-sm text-hud-muted">{t('security.noCameras')}</p>
          : <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">{cameras.map((e) => <CameraThumb key={e.entityId} instanceId={instanceId} e={e} every={every} />)}</div>}
      </HudPanel>
    </div>
  );
}
