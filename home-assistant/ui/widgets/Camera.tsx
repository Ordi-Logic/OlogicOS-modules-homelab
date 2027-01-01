import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { inputClass, useInstances, useOpenWorkspace } from '@ologicos/sdk';
import CameraThumb from '../components/CameraThumb';
import { MODULE, nameOf, useEntities, useHA } from '../useHomeAssistant';

const REFRESH_S = 10;
const storageKey = (id: string) => `ologicos.ha.camera.${id}`;
const remembered = (id: string) => { try { return localStorage.getItem(storageKey(id)); } catch { return null; } };

/** Une caméra en direct : les caméras épinglées, ou toutes si aucune ne l'est. */
export default function Camera({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:home-assistant');
  const { data = [] } = useInstances(MODULE);
  const open = useOpenWorkspace();
  const ha = useHA(instanceId);
  const { page, error } = useEntities(instanceId, { domain: 'camera', limit: 50 }, ha.tick);
  const [chosen, setChosen] = useState(() => remembered(instanceId));
  const all = page?.items ?? [];
  const pins = new Set((ha.state?.pinned ?? []).map((p) => p.entityId));
  const pinned = all.filter((e) => pins.has(e.entityId));
  const cameras = pinned.length ? pinned : all;
  const camera = cameras.find((e) => e.entityId === chosen) ?? cameras[0];
  const choose = (id: string) => {
    setChosen(id);
    try { localStorage.setItem(storageKey(instanceId), id); } catch { /* stockage indisponible */ }
  };
  return (
    <div className="flex h-full flex-col gap-2 overflow-auto p-3" data-testid="ha-widget-camera">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="truncate text-left text-sm font-medium hover:text-hud-primary" onClick={() => open(MODULE, { instanceId })}>{data.find((i) => i.id === instanceId)?.name ?? '—'}</button>
        {cameras.length > 1 && camera && (
          <div className="widget-nodrag w-2/5 shrink-0">
            <select className={inputClass} aria-label={t('widget.camera')} value={camera.entityId} onChange={(e) => choose(e.target.value)}>
              {cameras.map((e) => <option key={e.entityId} value={e.entityId}>{nameOf(e)}</option>)}
            </select>
          </div>
        )}
      </div>
      {camera ? <CameraThumb key={`${instanceId}:${camera.entityId}`} instanceId={instanceId} e={camera} every={REFRESH_S} />
        : <p className="text-sm text-hud-muted">{error ? t('loadError') : page ? t('security.noCameras') : t('loading')}</p>}
    </div>
  );
}
