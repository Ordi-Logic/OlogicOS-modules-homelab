import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, StatusDot } from '@ologicos/sdk';
import { base, fmtInt, useSnapshot, type Ranked } from '../useAdguard';

export type TopKind = 'domains' | 'clients' | 'blocked';
interface Clients { clients: { name: string; ids: string[] }[]; auto: { name: string; ip: string }[] }

/** Noms des postes connus d'AdGuard (adresse → nom) ; à défaut l'adresse reste affichée. */
function useClientNames(instanceId: string, enabled: boolean) {
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (!enabled) return undefined;
    const ctrl = new AbortController();
    apiFetch<Clients>(`${base(instanceId)}/clients`, { signal: ctrl.signal }).then((r) => {
      const map = new Map<string, string>();
      for (const c of r.auto ?? []) if (c.name) map.set(c.ip, c.name);
      for (const c of r.clients ?? []) if (c.name) for (const id of c.ids) map.set(id, c.name);
      setNames(map);
    }).catch(() => undefined);
    return () => ctrl.abort();
  }, [instanceId, enabled]);
  return names;
}

/** Classement d'une instance : 10 lignes, 5 en mode liste du bureau. */
export function TopList({ instanceId, kind, compact }: { instanceId: string; kind: TopKind; compact?: boolean }) {
  const { t, i18n } = useTranslation('mod:adguard-home');
  const { snapshot, status } = useSnapshot(instanceId);
  const names = useClientNames(instanceId, kind === 'clients');
  const rows: Ranked[] = (snapshot?.top?.[kind] ?? []).slice(0, compact ? 5 : 10);
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="flex h-full flex-col gap-1.5 p-3" data-testid={`adguard-top-${kind}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="hud-label truncate">{t(`widgetVariants.top-${kind}`)}</span>
        <StatusDot status={status} label={false} />
      </div>
      {rows.length === 0 ? <p className="text-sm text-hud-muted">{t('widget.noData')}</p> : (
        <ol className="min-h-0 flex-1 overflow-auto">
          {rows.map((r) => (
            <li key={r.name} className="flex flex-col gap-0.5 py-0.5">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="truncate" title={r.name}>{names.get(r.name) ?? r.name}</span>
                <span className="tabular-nums text-hud-muted">{fmtInt(r.count, i18n.language)}</span>
              </div>
              <div className="h-0.5 rounded bg-hud-border/40" aria-hidden="true">
                <div className={`h-full rounded ${kind === 'blocked' ? 'bg-hud-warn' : 'bg-hud-primary'}`} style={{ width: `${(r.count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
