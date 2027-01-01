import { useTranslation } from 'react-i18next';
import { StatusDot, useInstances } from '@ologicos/sdk';
import { useTarget } from '../useTarget';

function Band({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation('mod:ping-monitor');
  const { samples, stats, status } = useTarget(id);
  const summary = stats.uptimePct === null ? t('widget.noData') : t('widget.band', { count: stats.count, uptime: stats.uptimePct });
  return (
    <li className="border-t border-hud-border/50 py-1.5 first:border-0" data-testid="ping-band">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-sm"><StatusDot status={status} label={false} /><span className="truncate">{name}</span></span>
        <span className="shrink-0 text-xs tabular-nums text-hud-muted">{summary}</span>
      </div>
      <div role="img" aria-label={`${name} : ${summary}`} className="flex h-3 justify-end gap-px overflow-hidden rounded bg-hud-border/30">
        {samples.map((s) => <span key={s.ts} data-ok={s.ok} className={`min-w-px flex-1 ${s.ok ? 'bg-hud-ok' : 'bg-hud-danger'}`} />)}
      </div>
    </li>
  );
}

/** Une bande par cible : les derniers contrôles gardés par le serveur, du plus ancien au plus récent. */
export default function Bands({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:ping-monitor');
  const { data = [] } = useInstances('ping-monitor');
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  if (!list.length) return <p className="p-3 text-sm text-hud-muted">{t('empty')}</p>;
  return <ul className="hud-instance-list h-full overflow-auto p-3" data-testid="ping-bands">{list.map((i) => <Band key={i.id} id={i.id} name={i.name} />)}</ul>;
}
