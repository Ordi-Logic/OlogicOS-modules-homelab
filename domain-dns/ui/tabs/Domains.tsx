import { useTranslation } from 'react-i18next';
import { HudPanel } from '@ologicos/sdk';
import { daysClass, type Domain } from '../useDns';

export default function Domains({ domains }: { domains: Domain[] }) {
  const { t, i18n } = useTranslation('mod:domain-dns');
  const sorted = [...domains].sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity));
  return (
    <HudPanel title={t('domains.title')}>
      {sorted.length === 0 ? <p className="text-sm text-hud-muted">{t('domains.empty')}</p> : (
        <div className="overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="hud-label"><tr><th className="p-1">{t('domains.name')}</th><th className="p-1">{t('domains.expires')}</th><th className="p-1">{t('domains.left')}</th><th className="p-1">{t('domains.nameServers')}</th><th className="p-1">{t('domains.autoRenew')}</th><th className="p-1">{t('domains.source')}</th></tr></thead>
            <tbody>
              {sorted.map((d) => (
                <tr key={d.name} className="border-t border-hud-border/50" data-testid="dns-domain-row">
                  <td className="p-1 text-hud-primary">{d.name}</td>
                  <td className="p-1">{d.expires ? new Date(d.expires).toLocaleDateString(i18n.language) : t('domains.unknown')}</td>
                  <td className={`p-1 tabular-nums ${daysClass(d.daysLeft)}`}>{d.daysLeft ?? '—'}</td>
                  <td className="max-w-72 truncate p-1" title={d.nameServers.join(', ')}>{d.nameServers.join(', ') || '—'}</td>
                  <td className="p-1">{d.autoRenew === null ? '—' : t(d.autoRenew ? 'domains.yes' : 'domains.no')}</td>
                  <td className="p-1 text-hud-muted">{t(`domains.sources.${d.source}`)}</td>
                </tr>))}
            </tbody>
          </table>
        </div>)}
    </HudPanel>
  );
}
