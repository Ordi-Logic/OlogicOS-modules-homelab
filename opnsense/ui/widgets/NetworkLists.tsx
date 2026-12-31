import { useTranslation } from 'react-i18next';
import { StatusDot } from '@ologicos/sdk';
import { fmtBps, healthText, useSnapshot } from '../useOpnsense';

export type ListKind = 'gateways' | 'interfaces';

/** Toutes les passerelles, ou toutes les interfaces avec leur débit. */
export function NetworkList({ instanceId, kind }: { instanceId: string; kind: ListKind }) {
  const { t } = useTranslation('mod:opnsense');
  const { snapshot: s, status } = useSnapshot(instanceId);
  const row = 'flex items-center justify-between gap-2 border-t border-hud-border/50 py-1 text-xs first:border-0';
  const rows = kind === 'gateways'
    ? (s?.gateways ?? []).map((g) => (
      <li key={g.name} className={row}>
        <span className="truncate">{g.name}</span>
        <span className={`shrink-0 tabular-nums ${healthText[g.health]}`}>
          {t(`gateway.health.${g.health}`)} · {g.rttMs === null ? '—' : `${g.rttMs} ${t('unit.ms')}`}{g.lossPct ? ` · ${g.lossPct} %` : ''}
        </span>
      </li>))
    : (s?.interfaces ?? []).map((i) => (
      <li key={i.id} className={row}>
        <span className={`truncate ${i.status === 'up' ? '' : 'text-hud-danger'}`}>{i.descr}</span>
        <span className="shrink-0 tabular-nums text-hud-muted">{i.status === 'up' ? `↓ ${fmtBps(i.rxBps, t)} · ↑ ${fmtBps(i.txBps, t)}` : t('widget.ifaceDown')}</span>
      </li>));
  return (
    <div className="flex h-full flex-col gap-1.5 p-3" data-testid={`opnsense-${kind}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="hud-label truncate">{t(`widgetVariants.${kind}`)}</span>
        <StatusDot status={status} label={false} />
      </div>
      {rows.length === 0 ? <p className="text-sm text-hud-muted">{t('widget.noData')}</p> : <ul className="min-h-0 flex-1 overflow-auto">{rows}</ul>}
    </div>
  );
}
