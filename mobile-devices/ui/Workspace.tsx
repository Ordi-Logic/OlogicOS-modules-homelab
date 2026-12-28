import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, HudPanel, InstancePicker, Meter, Modal, Sparkline, StatusDot, useAuthRole, useInstances, type WorkspaceProps } from '@ologicos/sdk';
import { PairingDialog } from './PairingDialog';
import { Commands } from './Commands';
import { Update } from './Update';
import { Shares } from './Shares';
import { Location } from './Location';
import { MapSettings } from './MapSettings';
import { API, gib, usedPct, useDevice, type Battery } from './useDevice';

function Detail({ instanceId }: { instanceId: string }) {
  const { t, i18n } = useTranslation('mod:mobile-devices');
  const { state, error, refresh } = useDevice(instanceId);
  const [history, setHistory] = useState<{ battery: Battery | null }[]>([]);
  const [confirm, setConfirm] = useState(false);
  const canAct = useAuthRole(['admin', 'operator']);
  useEffect(() => {
    let alive = true;
    apiFetch<{ samples: { battery: Battery | null }[] }>(`${API}/instances/${instanceId}/history`).then((r) => { if (alive) setHistory(r.samples); }).catch(() => {});
    return () => { alive = false; };
  }, [instanceId, state?.lastSeenAt]);

  if (error) return <p role="alert" className="text-sm text-hud-danger">{t('loadError')}</p>;
  if (!state) return null;
  if (!state.paired) return <p className="text-sm text-hud-muted">{t('notPaired')}</p>;
  const info = (label: string, v?: string) => <div><p className="hud-label">{label}</p><p className="truncate">{v || '—'}</p></div>;
  const date = (v: string | null | undefined) => (v ? new Date(v).toLocaleString(i18n.language) : undefined);
  const revoke = async () => { await apiFetch(`${API}/instances/${instanceId}/token`, { method: 'DELETE' }); setConfirm(false); await refresh(); };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm"><StatusDot status={state.online ? 'ok' : 'degraded'} label={false} />{t(state.online ? 'online' : 'offline')}</span>
        {canAct && state.canManage && <Button onClick={() => setConfirm(true)}>{t('revoke.action')}</Button>}
      </div>
      <HudPanel title={t('state')}>
        <div className="flex flex-col gap-3">
          <Meter label={t('battery')} value={state.battery?.level ?? null} warn={101} display={state.battery ? `${Math.round(state.battery.level)} %${state.battery.charging ? ` · ${t('charging')}` : ''}` : '—'} />
          <Meter label={t('storage')} value={usedPct(state.storage)} display={state.storage ? t('freeOf', { free: gib(state.storage.freeBytes), total: gib(state.storage.totalBytes) }) : '—'} />
          <Sparkline values={history.map((s) => s.battery?.level ?? null)} min={0} max={100} height={72} label={t('batteryHistory')} className="text-hud-primary" />
        </div>
      </HudPanel>
      {state.update?.available && <Update instanceId={instanceId} update={state.update} canSend={canAct && state.canManage} />}
      {canAct && state.canManage && <Commands instanceId={instanceId} />}
      {canAct && state.canManage && <Shares instanceId={instanceId} />}
      {state.canManage && <Location instanceId={instanceId} refreshKey={state.lastSeenAt} />}
      {(state.network || state.usage) && (
        <HudPanel title={t('network.title')}>
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            {state.network && info(t('network.type'), [t(`network.types.${state.network.type}`), state.network.generation?.toUpperCase()].filter(Boolean).join(' · '))}
            {state.network?.operator && info(t('network.operator'), state.network.operator)}
            {state.network?.level !== undefined && info(t('network.signal'), `${state.network.level}/4`)}
            {state.usage && info(t('network.mobile'), t('network.gb', { value: gib(state.usage.mobileBytes) }))}
            {state.usage && info(t('network.wifi'), t('network.gb', { value: gib(state.usage.wifiBytes) }))}
          </div>
        </HudPanel>
      )}
      <HudPanel title={t('device')}>
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          {info(t('model'), [state.device?.manufacturer, state.device?.model].filter(Boolean).join(' '))}
          {info(t('android'), state.device?.androidVersion)}
          {info(t('appVersion'), state.device?.appVersion)}
          {info(t('lastSeen'), date(state.lastSeenAt))}
          {info(t('pairedAt'), date(state.pairedAt))}
        </div>
      </HudPanel>
      {confirm && (
        <Modal title={t('revoke.title')} onClose={() => setConfirm(false)}>
          <p className="mb-3 text-sm">{t('revoke.confirm')}</p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setConfirm(false)}>{t('cancel')}</Button>
            <Button variant="primary" onClick={() => void revoke()}>{t('revoke.action')}</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function Workspace({ initialInstanceId }: WorkspaceProps) {
  const { t } = useTranslation('mod:mobile-devices');
  const { data = [] } = useInstances('mobile-devices');
  const [id, setId] = useState<string | undefined>(initialInstanceId);
  const [pairing, setPairing] = useState(false);
  const [mapSettings, setMapSettings] = useState(false);
  const isAdmin = useAuthRole(['admin']);
  const canAct = useAuthRole(['admin', 'operator']);
  const current = data.some((i) => i.id === id) ? id : data[0]?.id;
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-4 text-hud-text">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-hud-primary">{t('title')}</h2>
        <div className="w-60"><InstancePicker moduleId="mobile-devices" value={current} onChange={setId} /></div>
        {canAct && <Button variant="primary" onClick={() => setPairing(true)}>{t('pairing.title')}</Button>}
        {isAdmin && <Button onClick={() => setMapSettings(true)}>{t('mapSettings.title')}</Button>}
      </div>
      {current ? <Detail key={current} instanceId={current} /> : <p className="text-sm text-hud-muted">{t('empty')}</p>}
      {mapSettings && <MapSettings onClose={() => setMapSettings(false)} />}
      {pairing && <PairingDialog onClose={() => setPairing(false)} />}
    </div>
  );
}
