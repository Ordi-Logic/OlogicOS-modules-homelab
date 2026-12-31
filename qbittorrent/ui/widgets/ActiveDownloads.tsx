import { useTranslation } from 'react-i18next';
import { Meter, StatusDot } from '@ologicos/sdk';
import { fmtEta, fmtPct, fmtSpeed, matchesFilter, useSnapshot } from '../useQbit';

/** Téléchargements en cours, les plus rapides d'abord : 10 lignes, 5 en mode liste. */
export function ActiveDownloads({ instanceId, compact }: { instanceId: string; compact?: boolean }) {
  const { t, i18n } = useTranslation('mod:qbittorrent');
  const { snapshot: s, status } = useSnapshot(instanceId);
  const rows = (s?.torrents ?? []).filter((x) => matchesFilter(x, 'downloading')).sort((a, b) => b.dlspeed - a.dlspeed).slice(0, compact ? 5 : 10);
  return (
    <div className="flex h-full flex-col gap-1.5 p-3" data-testid="qbittorrent-active">
      <div className="flex items-center justify-between gap-2">
        <span className="hud-label truncate">{t('widgetVariants.active')}</span>
        <StatusDot status={status} label={false} />
      </div>
      {rows.length === 0 ? <p className="text-sm text-hud-muted">{t('widget.noDownload')}</p> : (
        <ul className="min-h-0 flex-1 overflow-auto">
          {rows.map((x) => (
            <li key={x.hash} className="py-0.5">
              <Meter label={x.name} value={x.progress * 100} warn={101} display={fmtPct(x.progress, i18n.language)} />
              <p className="text-[11px] tabular-nums text-hud-muted">↓ {fmtSpeed(x.dlspeed, i18n.language)} · {fmtEta(x.eta)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
