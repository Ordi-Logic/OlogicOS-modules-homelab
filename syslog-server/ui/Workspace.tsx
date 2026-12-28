import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, InstancePicker, StatusDot, useAuthRole, useInstances, useOpenInstanceCreator, type Instance } from '@ologicos/sdk';
import { base, errCode, usePolled, type Rejected, type ServerStatus } from './api';
import { Logs } from './Logs';
import { Rules } from './Rules';

type Tab = 'logs' | 'sources' | 'rules' | 'status';
const TABS: Tab[] = ['logs', 'sources', 'rules', 'status'];

function Sources({ id }: { id: string }) {
  const { t } = useTranslation('mod:syslog-server');
  const canEdit = useAuthRole(['admin', 'operator']);
  const { data: st, reload: reloadStatus } = usePolled<ServerStatus>(`${base}/instances/${id}/status`, 10_000);
  const { data, reload } = usePolled<{ rejected: Rejected[] }>(canEdit ? `${base}/instances/${id}/rejected` : null, 5_000);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); await Promise.all([reload(), reloadStatus()]); } catch (e) { setErr(errCode(e)); } };
  // API d'instances standard : droits de propriété appliqués par le cœur, puis application immédiate par le module.
  const allow = (ip: string) => run(async () => {
    // Liste relue à chaque fois : plusieurs autorisations à la suite ne doivent pas s'écraser.
    const fresh = await apiFetch<Instance>(`/api/instances/${id}`);
    const current = String(fresh.config?.sources ?? '').trim();
    await apiFetch(`/api/instances/${id}`, { method: 'PATCH', json: { config: { sources: current ? `${current}\n${ip}` : ip } } });
    await apiFetch(`${base}/instances/${id}/apply`, { method: 'POST', json: {} });
  });
  return (
    <div className="flex flex-col gap-3 p-3" data-testid="syslog-sources">
      {err && <p className="text-sm text-hud-danger" role="alert">{t(`errors.${err}`, { defaultValue: err })}</p>}
      <div><h4 className="hud-label mb-1">{t('sources.allowed')}</h4>
        <ul className="text-sm">{(st?.sources ?? []).map((s) => <li key={s.cidr} className="flex justify-between gap-2 border-t border-hud-border/40 py-1 first:border-0"><span className="font-mono">{s.cidr}</span><span className="text-hud-muted">{s.name}</span></li>)}</ul>
        {st && st.sources.length === 0 && <p className="text-sm text-hud-warn">{t('sources.none')}</p>}
      </div>
      {canEdit && (
        <div><h4 className="hud-label mb-1">{t('sources.rejected')}</h4>
          <table className="w-full text-sm"><thead><tr className="text-left text-hud-muted"><th>IP</th><th>{t('sources.count')}</th><th>{t('sources.last')}</th><th /></tr></thead>
            <tbody>{(data?.rejected ?? []).map((r) => (
              <tr key={r.ip} className="border-t border-hud-border/40"><td className="font-mono">{r.ip}</td><td className="tabular-nums">{r.count}</td><td>{new Date(r.last).toLocaleString()}</td>
                <td className="text-right"><Button onClick={() => void allow(r.ip)} data-testid={`syslog-allow-${r.ip}`}>{t('sources.allow')}</Button></td></tr>
            ))}</tbody></table>
          {data && data.rejected.length === 0 ? <p className="text-sm text-hud-muted">{t('sources.noRejected')}</p>
            : <div className="mt-2"><Button onClick={() => void run(() => apiFetch(`${base}/instances/${id}/rejected`, { method: 'DELETE' }))}>{t('sources.clear')}</Button></div>}
        </div>
      )}
    </div>
  );
}

function Status({ id }: { id: string }) {
  const { t } = useTranslation('mod:syslog-server');
  const { data: st, error } = usePolled<ServerStatus>(`${base}/instances/${id}/status`, 5_000);
  if (!st) return <p className="p-3 text-sm text-hud-muted">{error ? t(`errors.${error}`, { defaultValue: error }) : '…'}</p>;
  const kpi = (label: string, v: number) => <div className="rounded-md border border-hud-border p-2"><p className="text-xs text-hud-muted">{label}</p><p className="text-lg tabular-nums">{v}</p></div>;
  return (
    <div className="flex flex-col gap-3 p-3" data-testid="syslog-status">
      <div className="flex items-center gap-3"><StatusDot status={st.state} />{st.issues.length > 0 && <span className="text-sm text-hud-warn">{st.issues.map((i) => t(`errors.${i}`, { defaultValue: i })).join(' · ')}</span>}</div>
      <ul className="text-sm">
        {st.transports.map((x) => (
          <li key={x.id} className="flex flex-wrap justify-between gap-2 border-t border-hud-border/40 py-1 first:border-0">
            <span>{x.id.toUpperCase()} {x.port}</span>
            <span className={!x.enabled ? 'text-hud-muted' : x.listening ? 'text-hud-ok' : 'text-hud-danger'}>
              {!x.enabled ? t('status.disabled') : x.listening ? t('status.listening') : t(`errors.${x.code ?? 'BIND_FAILED'}`, { defaultValue: x.code ?? '' })}
              {x.enabled && x.id !== 'udp' && ` · ${t('status.connections', { count: x.connections })}`}
              {x.certNotAfter && ` · ${t('status.certUntil', { date: new Date(x.certNotAfter).toLocaleDateString() })}`}
            </span>
          </li>
        ))}
        {st.retentionDays != null && <li className="flex justify-between gap-2 border-t border-hud-border/40 py-1"><span>{t('status.retention')}</span><span>{t('status.days', { count: st.retentionDays })}</span></li>}
      </ul>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        {kpi(t('status.received'), st.received)}{kpi(t('status.perMinute'), st.perMinute)}{kpi(t('status.errors'), st.errors ?? 0)}
        {kpi(t('status.rejected'), st.rejected)}{kpi(t('status.dropped'), st.dropped)}{kpi(t('status.unparsed'), st.unparsed ?? 0)}
      </div>
      <p className="text-xs text-hud-muted">{t('status.sinceStart')}</p>
    </div>
  );
}

export default function Workspace({ initialInstanceId }: { initialInstanceId?: string }) {
  const { t } = useTranslation('mod:syslog-server');
  const { data: instances = [] } = useInstances('syslog-server');
  const canAdd = useAuthRole(['admin', 'operator']);
  const openCreator = useOpenInstanceCreator();
  const [picked, setPicked] = useState(initialInstanceId ?? '');
  const [tab, setTab] = useState<Tab>('logs');
  const instance = instances.find((i) => i.id === picked) ?? instances[0];
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {instances.length > 0 && <div className="w-60 px-3 pt-3"><InstancePicker moduleId="syslog-server" value={instance?.id ?? ''} onChange={(v) => setPicked(v ?? '')} /></div>}
      {!instance ? <div className="flex flex-col items-start gap-3 p-3"><p className="text-sm text-hud-muted">{t('empty')}</p>{canAdd && <Button variant="primary" onClick={() => openCreator('syslog-server')} data-testid="syslog-add-instance">{t('addInstance')}</Button>}</div> : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div role="tablist" className="flex gap-1 border-b border-hud-border px-2">
            {TABS.map((k) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-hud-accent text-hud-primary' : 'text-hud-muted'}`} onClick={() => setTab(k)}>{t(`tabs.${k}`)}</button>)}
          </div>
          <div className="min-h-0 flex-1 overflow-auto" role="tabpanel">
            {tab === 'logs' && <Logs id={instance.id} />}{tab === 'sources' && <Sources key={instance.id} id={instance.id} />}{tab === 'rules' && <Rules id={instance.id} />}{tab === 'status' && <Status id={instance.id} />}
          </div>
        </div>
      )}
    </div>
  );
}
