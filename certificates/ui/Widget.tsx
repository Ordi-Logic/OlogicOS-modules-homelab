import { useTranslation } from 'react-i18next';
import { Button, useInstances, useOpenWorkspace, type WidgetProps } from '@ologicos/sdk';
import { daysClass, daysLeft, MODULE, useCerts } from './useCerts';
import Timeline from './widgets/Timeline';

function Issuer({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation('mod:certificates');
  const { data } = useCerts(id);
  const open = useOpenWorkspace();
  const certs = data?.certificates ?? [];
  const next = certs.filter((c) => c.notAfter).sort((a, b) => a.notAfter!.localeCompare(b.notAfter!))[0];
  const failed = certs.filter((c) => c.status === 'failed' || c.status === 'manual').length;
  return (
    <li className="flex flex-col gap-1 border-t border-hud-border/50 py-1.5 first:border-0" data-testid="certificates-widget">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="text-xs text-hud-muted">{t('widget.count', { count: certs.length })}</span>
      </div>
      {next && <p className={`truncate text-xs ${daysClass(daysLeft(next.notAfter))}`}>{t('widget.next', { name: next.names[0], days: daysLeft(next.notAfter) })}</p>}
      {failed > 0 && <p className="text-xs text-hud-danger">{t('widget.attention', { count: failed })}</p>}
      <Button onClick={() => open(MODULE, { instanceId: id })}>{t('widget.open')}</Button>
    </li>
  );
}

export default function Widget({ instanceId, instanceIds, variant }: WidgetProps) {
  if (variant === 'timeline') return <Timeline ids={instanceId ? [instanceId] : instanceIds} />;
  return <Issuers instanceId={instanceId} instanceIds={instanceIds} />;
}

function Issuers({ instanceId, instanceIds }: Pick<WidgetProps, 'instanceId' | 'instanceIds'>) {
  const { t } = useTranslation('mod:certificates');
  const { data = [] } = useInstances(MODULE);
  const list = data.filter((i) => i.enabled && (instanceId ? i.id === instanceId : !instanceIds || instanceIds.includes(i.id)));
  if (!list.length) return <p className="p-3 text-sm text-hud-muted">{t('empty')}</p>;
  return <ul className="hud-instance-list h-full overflow-auto p-3">{list.map((i) => <Issuer key={i.id} id={i.id} name={i.name} />)}</ul>;
}
