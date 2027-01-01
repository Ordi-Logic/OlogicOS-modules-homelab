import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Sparkline, useInstances } from '@ologicos/sdk';
import { fullAt, type UsagePoint } from '../forecast';
import { base, MODULE, useSnapshot, type Pool } from '../useTruenas';

const DAYS = 30;
const RELOAD_MS = 30 * 60_000;

function PoolTrend({ instanceId, pool }: { instanceId: string; pool: Pool }) {
  const { t, i18n } = useTranslation('mod:truenas');
  const [points, setPoints] = useState<UsagePoint[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => apiFetch<{ points: UsagePoint[] }>(`${base(instanceId)}/pool-history?pool=${encodeURIComponent(pool.name)}&days=${DAYS}`)
      .then((r) => { if (alive) { setPoints(r.points); setFailed(false); } }).catch(() => { if (alive) setFailed(true); });
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, RELOAD_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [instanceId, pool.name]);
  const full = points ? fullAt(points) : null;
  return (
    <li className="border-t border-hud-border/50 py-1.5 first:border-0" data-testid="truenas-trend-pool">
      <div className="flex justify-between gap-2 text-xs"><span className="truncate">{pool.name}</span><span className="tabular-nums">{pool.pct === null ? '—' : `${Math.round(pool.pct)} %`}</span></div>
      <Sparkline values={(points ?? []).map((p) => p.pct)} min={0} max={100} label={t('widget.trend', { pool: pool.name, days: DAYS })} className="text-hud-primary" />
      {failed ? <p role="alert" className="text-xs text-hud-danger">{t('widget.trendError')}</p>
        : points && <p className="text-xs text-hud-muted">{full ? t('widget.fullOn', { date: full.toLocaleDateString(i18n.language) }) : t('widget.noForecast')}</p>}
    </li>
  );
}

/** Remplissage de chaque pool sur 30 jours et date de saturation estimée. */
export default function Trend({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:truenas');
  const { data = [] } = useInstances(MODULE);
  const { snapshot } = useSnapshot(instanceId);
  const pools = snapshot?.pools ?? [];
  return (
    <div className="flex h-full flex-col gap-2 p-3" data-testid="truenas-trend">
      <span className="truncate text-sm font-medium">{data.find((i) => i.id === instanceId)?.name ?? '—'}</span>
      {pools.length === 0 ? <p className="text-sm text-hud-muted">{t('widget.noPools')}</p>
        : <ul className="min-h-0 flex-1 overflow-auto">{pools.map((p) => <PoolTrend key={p.name} instanceId={instanceId} pool={p} />)}</ul>}
    </div>
  );
}
