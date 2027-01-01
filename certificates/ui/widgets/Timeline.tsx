import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useInstances, useOpenWorkspace } from '@ologicos/sdk';
import { daysClass, daysLeft, MODULE, useCerts, type Cert } from '../useCerts';

interface Loaded { certs: Cert[]; failed: boolean }

/** Charge les certificats d'un émetteur et les remonte à la liste commune. */
function Loader({ id, onData }: { id: string; onData: (id: string, value: Loaded) => void }) {
  const { data, error } = useCerts(id);
  useEffect(() => { if (data || error) onData(id, { certs: data?.certificates ?? [], failed: error }); }, [id, data, error, onData]);
  return null;
}

/** Tous les certificats des émetteurs choisis, de l'échéance la plus proche à la plus lointaine. */
export default function Timeline({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:certificates');
  const { data = [] } = useInstances(MODULE);
  const open = useOpenWorkspace();
  const [byId, setById] = useState<Record<string, Loaded>>({});
  const onData = useCallback((id: string, value: Loaded) => setById((all) => ({ ...all, [id]: value })), []);
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  if (!list.length) return <p className="p-3 text-sm text-hud-muted">{t('empty')}</p>;
  // Les certificats sans échéance (échec, validation manuelle) passent en tête : ce sont eux qui demandent une action.
  const rows = list.flatMap((i) => (byId[i.id]?.certs ?? []).map((c) => ({ c, issuer: i })))
    .sort((a, b) => (a.c.notAfter ?? '').localeCompare(b.c.notAfter ?? ''));
  const loaded = list.every((i) => byId[i.id]);
  return (
    <div className="flex h-full flex-col p-3" data-testid="certificates-timeline">
      {list.map((i) => <Loader key={i.id} id={i.id} onData={onData} />)}
      {list.some((i) => byId[i.id]?.failed) && <p role="alert" className="text-xs text-hud-danger">{t('loadError')}</p>}
      {rows.length === 0 ? <p className="text-sm text-hud-muted">{loaded ? t('widget.noCerts') : t('widget.loading')}</p> : (
        <ul className="min-h-0 flex-1 overflow-auto">
          {rows.map(({ c, issuer }) => {
            const days = daysLeft(c.notAfter);
            const attention = c.status === 'failed' || c.status === 'manual';
            return (
              <li key={`${issuer.id}:${c.certId}`} className="border-t border-hud-border/50 first:border-0">
                <button type="button" className="flex w-full items-center justify-between gap-2 py-1 text-left text-sm hover:text-hud-accent" onClick={() => open(MODULE, { instanceId: issuer.id })}>
                  <span className="min-w-0">
                    <span className="block truncate">{c.names[0]}</span>
                    {list.length > 1 && <span className="block truncate text-xs text-hud-muted">{issuer.name}</span>}
                  </span>
                  <span className={`shrink-0 text-xs tabular-nums ${attention ? 'text-hud-danger' : daysClass(days)}`}>
                    {attention ? t('widget.toCheck') : days === null ? t('widget.pending') : t('widget.days', { count: days })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
