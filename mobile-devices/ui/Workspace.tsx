import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, HudPanel, IconButton, inputClass, Meter, Modal, Sparkline, StatusDot, useAuthRole, useInstances, useIsPocket, useOpenInstanceEditor, type Instance, type WorkspaceProps } from '@ologicos/sdk';
import { PairingDialog } from './PairingDialog';
import { Commands } from './Commands';
import { Update } from './Update';
import { Shares } from './Shares';
import { Location } from './Location';
import { MAP_HEIGHT, MapView, type Layer } from './MapView';
import { useLocations } from './useLocations';
import { fit, type Point } from './geo';
import { MapSettings } from './MapSettings';
import { API, gib, usedPct, useDevice, type Battery } from './useDevice';

const COLORS = ['text-hud-primary', 'text-hud-accent', 'text-hud-ok', 'text-hud-warn', 'text-hud-danger'];

type LocationProps = Omit<Parameters<typeof Location>[0], 'instanceId'>;
interface DetailProps {
  instance: Instance;
  /** Dernière communication d'un téléphone que l'on gère (`null` sinon) : pilote le chargement de sa position. */
  onSeen: (id: string, seen: string | null) => void;
  location: LocationProps;
}

/** Colonne d'un téléphone. */
function Detail({ instance, onSeen, location }: DetailProps) {
  const instanceId = instance.id;
  const { t, i18n } = useTranslation('mod:mobile-devices');
  const { state, error, refresh } = useDevice(instanceId);
  const [history, setHistory] = useState<{ battery: Battery | null }[]>([]);
  const [confirm, setConfirm] = useState(false);
  const canAct = useAuthRole(['admin', 'operator']);
  const isAdmin = useAuthRole(['admin']);
  const pocket = useIsPocket();
  const openEditor = useOpenInstanceEditor();
  const seen = state?.paired && state.canManage ? state.lastSeenAt ?? '' : null;
  useEffect(() => { onSeen(instanceId, seen); }, [instanceId, seen, onSeen]);
  useEffect(() => () => onSeen(instanceId, null), [instanceId, onSeen]); // colonne retirée
  useEffect(() => {
    let alive = true;
    apiFetch<{ samples: { battery: Battery | null }[] }>(`${API}/instances/${instanceId}/history`).then((r) => { if (alive) setHistory(r.samples); }).catch(() => {});
    return () => { alive = false; };
  }, [instanceId, state?.lastSeenAt]);

  const paired = !error && !!state?.paired;
  const info = (label: string, v?: string) => <div><p className="hud-label">{label}</p><p className="truncate">{v || '—'}</p></div>;
  const date = (v: string | null | undefined) => (v ? new Date(v).toLocaleString(i18n.language) : undefined);
  const revoke = async () => { await apiFetch(`${API}/instances/${instanceId}/token`, { method: 'DELETE' }); setConfirm(false); await refresh(); };
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label={instance.name}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <h3 className="truncate font-medium">{instance.name}</h3>
          {paired && <><StatusDot status={state.online ? 'ok' : 'degraded'} label={false} />{t(state.online ? 'online' : 'offline')}</>}
        </span>
        <span className="flex items-center gap-1">
          {paired && canAct && state.canManage && <Button onClick={() => setConfirm(true)}>{t('revoke.action')}</Button>}
          {isAdmin && !pocket && <IconButton icon="sliders" label={t('configure', { name: instance.name })} onClick={() => openEditor('mobile-devices', instanceId)} />}
        </span>
      </div>
      {error && <p role="alert" className="text-sm text-hud-danger">{t('loadError')}</p>}
      {!error && state && !state.paired && <p className="text-sm text-hud-muted">{t('notPaired')}</p>}
      {paired && (<>
      <HudPanel title={t('state')} collapsible defaultOpen={false}>
        <div className="flex flex-col gap-3">
          <Meter label={t('battery')} value={state.battery?.level ?? null} warn={101} display={state.battery ? `${Math.round(state.battery.level)} %${state.battery.charging ? ` · ${t('charging')}` : ''}` : '—'} />
          <Meter label={t('storage')} value={usedPct(state.storage)} display={state.storage ? t('freeOf', { free: gib(state.storage.freeBytes), total: gib(state.storage.totalBytes) }) : '—'} />
          <Sparkline values={history.map((s) => s.battery?.level ?? null)} min={0} max={100} height={72} label={t('batteryHistory')} className="text-hud-primary" />
        </div>
      </HudPanel>
      {state.update?.available && <Update instanceId={instanceId} update={state.update} canSend={canAct && state.canManage} />}
      {canAct && state.canManage && <Commands instanceId={instanceId} />}
      {canAct && state.canManage && <Shares instanceId={instanceId} />}
      {state.canManage && <Location instanceId={instanceId} {...location} />}
      {(state.network || state.usage) && (
        <HudPanel title={t('network.title')} collapsible defaultOpen={false}>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3 text-sm">
            {state.network && info(t('network.type'), [t(`network.types.${state.network.type}`), state.network.generation?.toUpperCase()].filter(Boolean).join(' · '))}
            {state.network?.operator && info(t('network.operator'), state.network.operator)}
            {state.network?.level !== undefined && info(t('network.signal'), `${state.network.level}/4`)}
            {state.usage && info(t('network.mobile'), t('network.gb', { value: gib(state.usage.mobileBytes) }))}
            {state.usage && info(t('network.wifi'), t('network.gb', { value: gib(state.usage.wifiBytes) }))}
          </div>
        </HudPanel>
      )}
      <HudPanel title={t('device')} collapsible defaultOpen={false}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3 text-sm">
          {info(t('model'), [state.device?.manufacturer, state.device?.model].filter(Boolean).join(' '))}
          {info(t('android'), state.device?.androidVersion)}
          {info(t('appVersion'), state.device?.appVersion)}
          {info(t('lastSeen'), date(state.lastSeenAt))}
          {info(t('pairedAt'), date(state.pairedAt))}
        </div>
      </HudPanel>
      </>)}
      {confirm && (
        <Modal title={t('revoke.title')} onClose={() => setConfirm(false)}>
          <p className="mb-3 text-sm">{t('revoke.confirm')}</p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setConfirm(false)}>{t('cancel')}</Button>
            <Button variant="primary" onClick={() => void revoke()}>{t('revoke.action')}</Button>
          </div>
        </Modal>
      )}
    </section>
  );
}

/** Téléphones cochés côte à côte, puis une carte qui réunit leurs positions. */
function Devices({ devices, colors }: { devices: Instance[]; colors: Record<string, string> }) {
  const { t } = useTranslation('mod:mobile-devices');
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [hours, setHours] = useState(24);
  const [manual, setManual] = useState<{ center: Point; zoom: number } | null>(null);
  const [width, setWidth] = useState(600);
  const [attribution, setAttribution] = useState('');
  const { byId, reload, setZones } = useLocations(seen, hours);
  useEffect(() => { apiFetch<{ attribution: string }>(`${API}/map`).then((r) => setAttribution(r.attribution)).catch(() => {}); }, []);
  const onSeen = useCallback((id: string, value: string | null) => {
    setSeen((all) => {
      if (value !== null) return all[id] === value ? all : { ...all, [id]: value };
      if (!(id in all)) return all;
      const { [id]: _gone, ...rest } = all;
      return rest;
    });
  }, []);

  const layers = useMemo<Layer[]>(() => devices.flatMap((d) => {
    const location = byId[d.id];
    if (seen[d.id] === undefined || !location?.data) return [];
    return [{
      id: d.id, name: d.name, color: colors[d.id]!, position: location.data.position, track: location.data.track,
      zones: location.zones.map((z) => ({ lat: z.lat, lon: z.lon, radius: z.radius, label: z.name })),
    }];
  }), [devices, byId, colors, seen]);
  // Sans déplacement de la carte, la vue englobe toutes les positions (à défaut, les zones).
  const auto = useMemo(() => {
    const positions = layers.flatMap((l) => (l.position ? [l.position] : []));
    return fit(positions.length ? positions : layers.flatMap((l) => l.zones), width, MAP_HEIGHT);
  }, [layers, width]);
  const view = manual ?? auto;
  const recenter = (center: Point) => setManual({ center, zoom: view?.zoom ?? 15 });

  return (
    <>
      <div className="grid shrink-0 grid-flow-col auto-cols-[minmax(min(20rem,100%),1fr)] items-start gap-3 overflow-x-auto">
        {devices.map((d) => (
          <Detail
            key={d.id} instance={d} onSeen={onSeen}
            location={{ location: byId[d.id], center: view?.center ?? null, onCenter: recenter, onZones: (zones) => setZones(d.id, zones), onReload: () => reload(d.id) }}
          />
        ))}
      </div>
      {devices.some((d) => seen[d.id] !== undefined) && (
        <HudPanel title={t('location.mapTitle')} className="shrink-0" collapsible defaultOpen={false}>
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <select className={inputClass} aria-label={t('location.range')} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                {[24, 168, 720].map((h) => <option key={h} value={h}>{t(`location.last${h}`)}</option>)}
              </select>
              <Button disabled={!manual} onClick={() => setManual(null)}>{t('location.fitAll')}</Button>
            </div>
            {view
              ? <MapView center={view.center} zoom={view.zoom} onView={(center, zoom) => setManual({ center, zoom })} onWidth={setWidth} layers={layers} attribution={attribution} />
              : <p className="text-hud-muted">{t('location.none')}</p>}
          </div>
        </HudPanel>
      )}
    </>
  );
}

export default function Workspace({ initialInstanceId }: WorkspaceProps) {
  const { t } = useTranslation('mod:mobile-devices');
  const { data = [] } = useInstances('mobile-devices');
  const [selected, setSelected] = useState<string[]>(initialInstanceId ? [initialInstanceId] : []);
  const [pairing, setPairing] = useState(false);
  const [mapSettings, setMapSettings] = useState(false);
  const isAdmin = useAuthRole(['admin']);
  const canAct = useAuthRole(['admin', 'operator']);
  const checked = data.filter((i) => selected.includes(i.id));
  const devices = checked.length ? checked : data.slice(0, 1);
  const ids = devices.map((d) => d.id);
  const colorKey = data.map((d) => d.id).join();
  // Couleur stable : elle suit le rang du téléphone dans la liste, pas la sélection.
  const colors = useMemo(() => Object.fromEntries(colorKey.split(',').map((id, i) => [id, COLORS[i % COLORS.length]!])), [colorKey]);
  const toggle = (id: string) => setSelected(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-4 text-hud-text">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-hud-primary">{t('title')}</h2>
        {canAct && <Button variant="primary" onClick={() => setPairing(true)}>{t('pairing.title')}</Button>}
        {isAdmin && <Button onClick={() => setMapSettings(true)}>{t('mapSettings.title')}</Button>}
      </div>
      {data.length > 0 && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="hud-label mb-1">{t('selection')}</legend>
          {data.map((i) => (
            <label key={i.id} className={`flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1 text-sm ${ids.includes(i.id) ? 'border-hud-accent' : 'border-hud-border'}`}>
              <input type="checkbox" checked={ids.includes(i.id)} disabled={ids.length === 1 && ids[0] === i.id} onChange={() => toggle(i.id)} />
              {i.name}{i.enabled ? '' : ' (off)'}
            </label>
          ))}
        </fieldset>
      )}
      {devices.length ? <Devices devices={devices} colors={colors} /> : <p className="text-sm text-hud-muted">{t('empty')}</p>}
      {mapSettings && <MapSettings onClose={() => setMapSettings(false)} />}
      {pairing && <PairingDialog onClose={() => setPairing(false)} />}
    </div>
  );
}
