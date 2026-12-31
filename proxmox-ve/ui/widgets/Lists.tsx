import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Meter, StatusDot } from '@ologicos/sdk';
import { fmtBytes, useSnapshot, type Guest } from '../useProxmox';

export type ListKind = 'top-cpu' | 'top-ram' | 'storages';

function Line({ name, value, detail }: { name: string; value: number | null; detail: string }): ReactNode {
  return <li className="py-0.5"><Meter value={value} label={name} display={detail} /></li>;
}

/** VM/CT en marche les plus gourmands, ou stockages les plus remplis : 10 lignes, 5 en mode liste. */
export function ResourceList({ instanceId, kind, compact }: { instanceId: string; kind: ListKind; compact?: boolean }) {
  const { t } = useTranslation('mod:proxmox-ve');
  const { snapshot: s, status } = useSnapshot(instanceId);
  const limit = compact ? 5 : 10;
  const top = (by: (g: Guest) => number | null) => (s?.guests ?? [])
    .filter((g) => g.status === 'running' && !g.template && by(g) !== null)
    .sort((a, b) => by(b)! - by(a)!)
    .slice(0, limit);
  const rows = kind === 'storages'
    ? [...(s?.storages ?? [])].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)).slice(0, limit)
      .map((x) => <Line key={x.id} name={x.node ? `${x.name} (${x.node})` : x.name} value={x.pct} detail={`${fmtBytes(x.usedB, t)} / ${fmtBytes(x.totalB, t)}`} />)
    : top((g) => (kind === 'top-cpu' ? g.cpuPct : g.memB))
      .map((g) => <Line key={g.id} name={g.name} value={kind === 'top-cpu' ? g.cpuPct : g.memPct} detail={kind === 'top-cpu' ? `${g.cpuPct} %` : fmtBytes(g.memB, t)} />);
  return (
    <div className="flex h-full flex-col gap-1.5 p-3" data-testid={`proxmox-${kind}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="hud-label truncate">{t(`widgetVariants.${kind}`)}</span>
        <StatusDot status={status} label={false} />
      </div>
      {rows.length === 0 ? <p className="text-sm text-hud-muted">{t('widget.noData')}</p> : <ul className="min-h-0 flex-1 overflow-auto">{rows}</ul>}
    </div>
  );
}
