import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, InstancePicker, useAuthRole, useInstances, useWorkspaceHandoff, type WorkspaceProps, useConfirm } from '@ologicos/sdk';
import { base, daysClass, daysLeft, MODULE, useAction, useCerts, type Cert } from './useCerts';
import NewCertificate from './NewCertificate';
import Https from './Https';

function Row({ instanceId, cert, canAct, reload }: { instanceId: string; cert: Cert; canAct: boolean; reload: () => void }) {
  const { confirm, dialog } = useConfirm();
  const { t, i18n } = useTranslation('mod:certificates');
  const { run, busy, error } = useAction();
  const url = `${base(instanceId)}/certificates/${cert.certId}`;
  const act = async (fn: () => Promise<unknown>) => { await run(fn, { success: true }); reload(); };
  const days = daysLeft(cert.notAfter);
  const code = error ?? cert.error;
  return (
    <li className="flex flex-col gap-1 border-t border-hud-border/50 py-2 first:border-0" data-testid="cert-row">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{cert.names.join(', ')}</span>
        <span className={cert.status === 'valid' ? 'text-xs text-hud-ok' : cert.status === 'failed' ? 'text-xs text-hud-danger' : 'text-xs text-hud-warn'}>{t(`states.${cert.busy ? 'issuing' : cert.status}`)}</span>
        {cert.notAfter && <span className={`text-xs ${daysClass(days)}`}>{t('expires', { date: new Date(cert.notAfter).toLocaleDateString(i18n.language), days })}</span>}
        {canAct && (
          <span className="ml-auto flex items-center gap-2">
            <label className="flex items-center gap-1 text-xs text-hud-muted">
              <input type="checkbox" checked={cert.autoRenew} disabled={busy} onChange={(e) => void act(() => apiFetch(url, { method: 'PUT', json: { autoRenew: e.target.checked } }))} />{t('autoRenew')}
            </label>
            <Button disabled={busy || cert.busy} onClick={() => void act(() => apiFetch(`${url}/renew`, { method: 'POST', json: {} }))}>{t('renew')}</Button>
            <Button variant="danger" disabled={busy || cert.busy} onClick={() => void confirm({ message: t('confirmDelete', { name: cert.names[0] }), confirmLabel: t('delete'), danger: true }).then((ok) => { if (ok) void act(() => apiFetch(url, { method: 'DELETE' })); })}>{t('delete')}</Button>
          </span>)}
      </div>
      {code && <p role="alert" className="text-xs text-hud-danger">{t(`errors.${code}`, { defaultValue: code })}</p>}
      {cert.manualRecords && !cert.busy && (
        <div className="rounded border border-hud-border p-2 text-xs">
          <p className="text-hud-warn">{t('manual.intro')}</p>
          <ul>{cert.manualRecords.map((r) => <li key={r.value} className="break-all font-mono">{r.name} TXT &quot;{r.value}&quot;</li>)}</ul>
          {canAct && <Button className="mt-2" disabled={busy} onClick={() => void act(() => apiFetch(`${url}/validate`, { method: 'POST', json: {} }))}>{t('manual.validate')}</Button>}
        </div>)}
      {dialog}
    </li>
  );
}

function One({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:certificates');
  const { data, error, reload } = useCerts(instanceId);
  const canAct = useAuthRole(['admin', 'operator']);
  const [creating, setCreating] = useState(false);
  const download = async () => {
    const { certificatePem } = await apiFetch<{ certificatePem: string }>(`${base(instanceId)}/ca`);
    const href = URL.createObjectURL(new Blob([certificatePem], { type: 'application/x-pem-file' }));
    Object.assign(document.createElement('a'), { href, download: 'ologicos-ca.crt' }).click();
    URL.revokeObjectURL(href);
  };
  if (error) return <p role="alert" className="text-sm text-hud-danger">{t('loadError')}</p>;
  if (!data) return <p className="text-sm text-hud-muted">{t('loading')}</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-hud-muted">{t(`kinds.${data.kind}`)}</span>
        <span className="ml-auto flex gap-2">
          {data.kind === 'internal-ca' && <Button onClick={() => void download()}>{t('ca.download')}</Button>}
          {canAct && <Button variant="primary" onClick={() => setCreating(true)}>{t('new.title')}</Button>}
        </span>
      </div>
      {data.kind === 'internal-ca' && <p className="text-xs text-hud-muted">{t('ca.hint')}</p>}
      {data.certificates.length === 0 ? <p className="text-sm text-hud-muted">{t('none')}</p>
        : <ul>{data.certificates.map((c) => <Row key={c.certId} instanceId={instanceId} cert={c} canAct={canAct} reload={() => void reload()} />)}</ul>}
      {creating && <NewCertificate instanceId={instanceId} kind={data.kind} onClose={() => setCreating(false)} onCreated={() => void reload()} />}
    </div>
  );
}

export default function Workspace({ initialInstanceId }: WorkspaceProps) {
  const { t } = useTranslation('mod:certificates');
  const { data = [] } = useInstances(MODULE);
  const isAdmin = useAuthRole(['admin']);
  const [id, setId] = useState<string | undefined>(initialInstanceId);
  const [tab, setTab] = useState<'certificates' | 'https'>('certificates');
  useWorkspaceHandoff(MODULE, (h) => { if (h.instanceId) setId(h.instanceId); });
  const current = id ?? data[0]?.id;
  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4 text-hud-text">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-hud-primary">{t('title')}</h2>
        {tab === 'certificates' && <div className="w-60"><InstancePicker moduleId={MODULE} value={current} onChange={setId} /></div>}
      </div>
      {isAdmin && (
        <div role="tablist" aria-label={t('title')} className="flex gap-1 border-b border-hud-border">
          {(['certificates', 'https'] as const).map((k) => (
            <button key={k} role="tab" type="button" aria-selected={tab === k}
              className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-hud-accent text-hud-primary' : 'text-hud-muted hover:text-hud-text'}`} onClick={() => setTab(k)}>{t(`tabs.${k}`)}</button>))}
        </div>)}
      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
        {tab === 'https' && isAdmin ? <Https /> : current ? <One key={current} instanceId={current} /> : <p className="text-sm text-hud-muted">{t('empty')}</p>}
      </div>
    </div>
  );
}
