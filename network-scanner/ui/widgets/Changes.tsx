import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, useInstances, useModuleEvents, useOpenWorkspace } from '@ologicos/sdk';
import { CHANGE_TONE } from '../changeTone';
import { base, MODULE, type Change } from '../useScanner';

/** Derniers changements du réseau : appareils apparus ou disparus, ports ouverts ou fermés. */
export default function Changes({ instanceId, compact }: { instanceId: string; compact?: boolean }) {
  const { t, i18n } = useTranslation('mod:network-scanner');
  const { data = [] } = useInstances(MODULE);
  const open = useOpenWorkspace();
  const [rows, setRows] = useState<Change[] | null>(null);
  const [failed, setFailed] = useState(false);
  const limit = compact ? 5 : 30;
  const load = useCallback(() => {
    apiFetch<{ changes: Change[] }>(`${base(instanceId)}/changes?limit=${limit}`)
      .then((r) => { setRows(r.changes); setFailed(false); }).catch(() => setFailed(true));
  }, [instanceId, limit]);
  useEffect(() => { setRows(null); load(); }, [load]);
  useModuleEvents(MODULE, instanceId, (e) => { if (e.type === 'network-scanner.scan-complete') load(); });
  const sorted = [...(rows ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div className="flex h-full flex-col gap-2 p-3" data-testid="netscan-changes">
      <button type="button" className="truncate text-left text-sm font-medium hover:text-hud-accent" onClick={() => open(MODULE, { instanceId })}>
        {data.find((i) => i.id === instanceId)?.name ?? '—'}
      </button>
      {failed && <p role="alert" className="text-xs text-hud-danger">{t('widget.changesError')}</p>}
      {rows === null ? !failed && <p className="text-sm text-hud-muted">{t('widget.loading')}</p>
        : sorted.length === 0 ? <p className="text-sm text-hud-muted">{t('changes.none')}</p> : (
          <ol className="min-h-0 flex-1 overflow-auto">
            {sorted.map((c, i) => (
              <li key={`${c.at}-${c.ip}-${c.type}-${i}`} className="border-t border-hud-border/50 py-1 text-xs first:border-0">
                <span className="flex justify-between gap-2">
                  <span className={`truncate ${CHANGE_TONE[c.type] ?? ''}`}>{t(`changes.${c.type}`, { defaultValue: c.type })}</span>
                  <span className="shrink-0 tabular-nums">{c.ip}{c.port ? `:${c.port}` : ''}</span>
                </span>
                <time className="tabular-nums text-hud-muted" dateTime={c.at}>{new Date(c.at).toLocaleString(i18n.language)}</time>
              </li>
            ))}
          </ol>
        )}
    </div>
  );
}
