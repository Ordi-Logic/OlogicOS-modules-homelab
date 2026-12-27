import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, HudPanel } from '@ologicos/sdk';
import { base, errText, useAction, useResource, type Ddns as State } from '../useDns';

export default function Ddns({ instanceId, canAct }: { instanceId: string; canAct: boolean }) {
  const { t, i18n } = useTranslation('mod:domain-dns');
  const { data } = useResource<{ enabled: boolean; last: State | null }>(`${base(instanceId)}/ddns`);
  const [fresh, setFresh] = useState<State | null>(null);
  const { run, busy, error } = useAction();
  const last = fresh ?? data?.last ?? null;
  const go = (dryRun: boolean) => void run(async () => setFresh(await apiFetch<State>(`${base(instanceId)}/ddns/run`, { method: 'POST', json: { dryRun } })), { success: true });
  return (
    <HudPanel title={t('ddns.title')}>
      {data && !data.enabled && <p className="mb-2 text-sm text-hud-warn">{t('ddns.disabled')}</p>}
      {canAct && <div className="mb-2 flex gap-2"><Button disabled={busy} onClick={() => go(true)}>{t('ddns.check')}</Button><Button variant="primary" disabled={busy} onClick={() => go(false)}>{t('ddns.sync')}</Button></div>}
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
      {!last ? <p className="text-sm text-hud-muted">{t('ddns.never')}</p> : (
        <>
          <p className="text-sm">{t('ddns.ip', { ip: [last.ip.ipv4, last.ip.ipv6].filter(Boolean).join(' · ') || '—' })} <span className="text-hud-muted">({new Date(last.ts).toLocaleString(i18n.language)})</span></p>
          {last.error && <p role="alert" className="text-sm text-hud-warn">{errText(t, last.error)}</p>}
          {last.results.length === 0 ? <p className="text-sm text-hud-muted">{t('ddns.empty')}</p> : (
            <ul className="text-sm">
              {last.results.map((r) => (
                <li key={`${r.name}/${r.type}`} className="flex justify-between gap-2 border-t border-hud-border/50 py-1" data-testid="dns-ddns-row">
                  <span className="truncate">{r.name} {r.type !== '*' && <span className="text-hud-muted">{r.type}</span>}</span>
                  <span className={r.status === 'failed' || r.status === 'not_found' ? 'text-hud-danger' : r.status === 'would_update' ? 'text-hud-warn' : 'text-hud-ok'}>{t(`ddns.status.${r.status}`)}{r.code && r.status === 'failed' ? ` — ${errText(t, r.code)}` : ''}</span>
                </li>))}
            </ul>)}
        </>)}
    </HudPanel>
  );
}
