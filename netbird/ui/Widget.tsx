import { useTranslation } from 'react-i18next';
import { Button, StatusDot, useInstances, useOpenWorkspace, type WidgetProps } from '@ologicos/sdk';
import { errText, MODULE, useSnapshot } from './useNetbird';

function Single({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:netbird');
  const { data = [] } = useInstances(MODULE);
  const { snapshot: s, status } = useSnapshot(instanceId);
  const open = useOpenWorkspace();
  return (
    <div className="flex h-full flex-col gap-2 p-3" data-testid="nb-widget">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{data.find((i) => i.id === instanceId)?.name ?? '—'}</span>
        <StatusDot status={status} />
      </div>
      {s?.error ? <p className="text-sm text-hud-danger">{errText(t, s.error)}</p> : s?.counts && (
        <div className="flex flex-wrap gap-3 text-sm">
          <span className="text-hud-primary">{t('header.peers', s.counts)}</span>
          {s.counts.gateways > 0 && <span className={s.counts.gatewaysOffline ? 'text-hud-danger' : 'text-hud-ok'}>{t('header.gateways', { up: s.counts.gateways - s.counts.gatewaysOffline, total: s.counts.gateways })}</span>}
          {s.counts.pending > 0 && <span className="text-hud-warn">{t('header.pending', { total: s.counts.pending })}</span>}
        </div>)}
      <ul className="min-h-0 flex-1 overflow-auto text-xs">
        {(s?.peers ?? []).slice(0, 6).map((p) => (
          <li key={p.id} className="flex justify-between gap-2 border-t border-hud-border/50 py-1 first:border-0">
            <span className="truncate">{p.name}</span><span className={p.connected ? 'text-hud-ok' : 'text-hud-muted'}>{t(p.connected ? 'online' : 'offline')}</span>
          </li>))}
      </ul>
      <Button onClick={() => open(MODULE, { instanceId })}>{t('open')}</Button>
    </div>
  );
}

function Row({ id, name }: { id: string; name: string }) {
  const { snapshot: s, status } = useSnapshot(id);
  return (
    <li className="flex items-center justify-between gap-2 border-t border-hud-border/50 py-1.5 first:border-0">
      <span className="truncate text-sm">{name}</span>
      <span className="flex items-center gap-3 text-xs tabular-nums text-hud-muted"><span>{s?.counts ? `${s.counts.online}/${s.counts.peers}` : '—'}</span><StatusDot status={status} label={false} /></span>
    </li>
  );
}

function Aggregate({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:netbird');
  const { data = [] } = useInstances(MODULE);
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  return (
    <div className="flex h-full flex-col p-3">
      {list.length === 0 ? <p className="text-sm text-hud-muted">{t('empty')}</p> : <ul className="hud-instance-list min-h-0 flex-1 overflow-auto">{list.map((i) => <Row key={i.id} id={i.id} name={i.name} />)}</ul>}
    </div>
  );
}

export default function Widget({ instanceId, instanceIds, mode }: WidgetProps) {
  return mode === 'single' && instanceId ? <Single instanceId={instanceId} /> : <Aggregate ids={instanceIds} />;
}
