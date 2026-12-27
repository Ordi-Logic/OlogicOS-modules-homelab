import { useTranslation } from 'react-i18next';
import { Button, StatusDot, useInstances, useOpenWorkspace, type WidgetProps } from '@ologicos/sdk';
import { daysClass, MODULE, useLatest } from './useDns';

const soonest = (domains: { name: string; daysLeft: number | null }[]) => domains.filter((d) => d.daysLeft !== null).sort((a, b) => a.daysLeft! - b.daysLeft!);

function Single({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:domain-dns');
  const { data = [] } = useInstances(MODULE);
  const { snapshot: s, status } = useLatest(instanceId);
  const open = useOpenWorkspace();
  const ip = s?.ddns ? s.ddns.ip.ipv4 ?? s.ddns.ip.ipv6 : null;
  return (
    <div className="flex h-full flex-col gap-2 p-3" data-testid="dns-widget">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{data.find((i) => i.id === instanceId)?.name ?? '—'}</span>
        <StatusDot status={status} />
      </div>
      {status === 'down' ? <p className="text-sm text-hud-danger">{t('widget.offline')}</p> : <p className="text-sm text-hud-primary">{s ? t('widget.zones', { count: s.zones.length }) : '—'}</p>}
      <ul className="min-h-0 flex-1 overflow-auto text-xs">
        {soonest(s?.domains ?? []).slice(0, 4).map((d) => <li key={d.name} className={`border-t border-hud-border/50 py-1 first:border-0 ${daysClass(d.daysLeft)}`}>{t('widget.next', { name: d.name, days: d.daysLeft })}</li>)}
      </ul>
      {ip && <p className="text-xs text-hud-muted">{t('widget.ddns', { ip })}</p>}
      <Button onClick={() => open(MODULE, { instanceId })}>{t('widget.open')}</Button>
    </div>
  );
}

function Row({ id, name }: { id: string; name: string }) {
  const { snapshot, status } = useLatest(id);
  const next = soonest(snapshot?.domains ?? [])[0];
  return (
    <li className="flex items-center justify-between gap-2 border-t border-hud-border/50 py-1.5 first:border-0">
      <span className="truncate text-sm">{name}</span>
      <span className="flex items-center gap-3 text-xs"><span className={daysClass(next?.daysLeft ?? null)}>{next ? `${next.name} · ${next.daysLeft}` : '—'}</span><StatusDot status={status} label={false} /></span>
    </li>
  );
}

function Aggregate({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:domain-dns');
  const { data = [] } = useInstances(MODULE);
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  return (
    <div className="flex h-full flex-col p-3">
      <p className="mb-1 text-xs text-hud-muted">{t('widget.summary', { count: list.length, down: list.filter((i) => i.status === 'down').length })}</p>
      {list.length === 0 ? <p className="text-sm text-hud-muted">{t('empty')}</p> : <ul className="hud-instance-list min-h-0 flex-1 overflow-auto">{list.map((i) => <Row key={i.id} id={i.id} name={i.name} />)}</ul>}
    </div>
  );
}

export default function Widget({ instanceId, instanceIds, mode }: WidgetProps) {
  return mode === 'single' && instanceId ? <Single instanceId={instanceId} /> : <Aggregate ids={instanceIds} />;
}
