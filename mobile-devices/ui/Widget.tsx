import { useTranslation } from 'react-i18next';
import { Meter, StatusDot, useInstances, type WidgetProps } from '@ologicos/sdk';
import { gib, usedPct, useDevice } from './useDevice';
import FleetMap from './widgets/FleetMap';

function Single({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:mobile-devices');
  const { data = [] } = useInstances('mobile-devices');
  const { state } = useDevice(instanceId);
  return (
    <div className="flex h-full flex-col gap-2 p-3" data-testid="mobile-widget">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{data.find((i) => i.id === instanceId)?.name ?? '—'}</span>
        <StatusDot status={state ? (state.online ? 'ok' : 'degraded') : 'unknown'} label={false} />
      </div>
      <Meter label={t('battery')} value={state?.battery?.level ?? null} warn={101} />
      <Meter label={t('storage')} value={usedPct(state?.storage ?? null)} display={state?.storage ? t('free', { size: gib(state.storage.freeBytes) }) : '—'} />
    </div>
  );
}

function Row({ id, name }: { id: string; name: string }) {
  const { state } = useDevice(id);
  return (
    <li className="flex items-center justify-between gap-2 border-t border-hud-border/50 py-1.5 first:border-0">
      <span className="truncate text-sm">{name}</span>
      <span className="flex items-center gap-3">
        <span className="text-xs tabular-nums text-hud-muted">{state?.battery ? `${Math.round(state.battery.level)} %` : '—'}</span>
        <StatusDot status={state ? (state.online ? 'ok' : 'degraded') : 'unknown'} label={false} />
      </span>
    </li>
  );
}

function Aggregate({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:mobile-devices');
  const { data = [] } = useInstances('mobile-devices');
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  if (!list.length) return <p className="p-3 text-sm text-hud-muted">{t('empty')}</p>;
  return <ul className="hud-instance-list h-full overflow-auto p-3">{list.map((i) => <Row key={i.id} id={i.id} name={i.name} />)}</ul>;
}

export default function Widget({ instanceId, instanceIds, mode, variant }: WidgetProps) {
  if (variant === 'map') return <FleetMap ids={instanceId ? [instanceId] : instanceIds} />;
  return mode === 'single' && instanceId ? <Single instanceId={instanceId} /> : <Aggregate ids={instanceIds} />;
}
