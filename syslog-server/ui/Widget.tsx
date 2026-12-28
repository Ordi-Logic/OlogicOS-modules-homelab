import { useTranslation } from 'react-i18next';
import { StatusDot, useInstances, type WidgetProps } from '@ologicos/sdk';
import { base, usePolled, type ServerStatus } from './api';

function Single({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:syslog-server');
  const { data: st } = usePolled<ServerStatus>(`${base}/instances/${instanceId}/status`, 10_000);
  return (
    <div className="flex h-full flex-col gap-2 p-3" data-testid="syslog-widget">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{st?.name ?? '—'}</span>
        <StatusDot status={st?.state ?? 'unknown'} />
      </div>
      <p className="truncate text-xs text-hud-muted">{(st?.transports ?? []).filter((x) => x.enabled).map((x) => `${x.id.toUpperCase()} ${x.port}`).join(' · ')}</p>
      <p className="text-2xl tabular-nums">{st?.perMinute ?? 0}<span className="ml-1 text-sm text-hud-muted">{t('widget.perMinute')}</span></p>
      <p className="text-xs text-hud-muted">{t('widget.summary', { received: st?.received ?? 0, errors: st?.errors ?? 0, rejected: st?.rejected ?? 0 })}</p>
    </div>
  );
}

function Aggregate({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:syslog-server');
  const { data = [] } = useInstances('syslog-server');
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  return (
    <div className="flex h-full flex-col p-3">
      <p className="mb-1 text-xs text-hud-muted">{t('widget.servers', { count: list.length, down: list.filter((i) => i.status === 'down').length })}</p>
      {list.length === 0 ? <p className="text-sm text-hud-muted">{t('empty')}</p> : (
        <ul className="hud-instance-list min-h-0 flex-1 overflow-auto">
          {list.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 border-t border-hud-border/50 py-1.5 first:border-0">
              <span className="truncate text-sm">{i.name}</span><StatusDot status={i.status} label={false} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Widget({ instanceId, instanceIds, mode }: WidgetProps) {
  return mode === 'single' && instanceId ? <Single instanceId={instanceId} /> : <Aggregate ids={instanceIds} />;
}
