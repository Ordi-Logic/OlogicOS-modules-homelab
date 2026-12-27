import { useTranslation } from 'react-i18next';
import { HudPanel } from '@ologicos/sdk';
import { base, errText, useResource } from '../useDns';

interface Action { ts: string; action: string; target: string; result: string }

export default function Log({ instanceId }: { instanceId: string }) {
  const { t, i18n } = useTranslation('mod:domain-dns');
  const { data } = useResource<{ actions: Action[] }>(`${base(instanceId)}/actions`);
  return (
    <HudPanel title={t('log.title')}>
      {data === null ? <p className="text-sm text-hud-muted">{t('loading')}</p> : !data?.actions.length ? <p className="text-sm text-hud-muted">{t('log.empty')}</p> : (
        <table className="w-full text-left text-sm">
          <thead className="hud-label"><tr><th className="p-1">{t('log.date')}</th><th className="p-1">{t('log.action')}</th><th className="p-1">{t('log.target')}</th><th className="p-1">{t('log.result')}</th></tr></thead>
          <tbody>
            {data.actions.map((a) => (
              <tr key={`${a.ts}${a.action}${a.target}`} className="border-t border-hud-border/50">
                <td className="p-1">{new Date(a.ts).toLocaleString(i18n.language)}</td><td className="p-1">{a.action}</td><td className="p-1">{a.target}</td>
                <td className={`p-1 ${a.result === 'ok' ? 'text-hud-ok' : 'text-hud-danger'}`}>{a.result === 'ok' ? 'OK' : errText(t, a.result)}</td>
              </tr>))}
          </tbody>
        </table>)}
    </HudPanel>
  );
}
