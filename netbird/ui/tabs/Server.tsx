import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button } from '@ologicos/sdk';
import { Fields, type Value } from '../components/Fields';
import Modal from '../components/Modal';
import { base, errText, useAction, useResource } from '../useNetbird';

interface Server {
  mode: 'deploy' | 'existing'; deployed: boolean; deploy: { status: 'running' | 'completed' | 'failed'; step: string; code: string | null } | null;
  host?: string; kind?: string; domain?: string; versions?: { server: string; dashboard: string }; containers?: { name: string; state: string; image: string }[];
}

export default function ServerTab({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:netbird');
  const { data, error, reload } = useResource<Server>(`${base(instanceId)}/server`);
  const action = useAction();
  const [v, setV] = useState<Record<string, Value>>({ domain: '', email: '', tls: 'traefik', trustedProxy: '', ownerEmail: '', ownerName: '', ownerPassword: '', server: '', dashboard: '' });
  const [confirm, setConfirm] = useState<'deploy' | 'upgrade' | null>(null);
  const [out, setOut] = useState<string | null>(null);
  const running = data?.deploy?.status === 'running';
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [running, reload]);
  const set = (k: string, value: Value) => setV((c) => ({ ...c, [k]: value }));
  const str = (k: string) => String(v[k] ?? '').trim();
  const post = <T,>(path: string, json: unknown) => apiFetch<T>(`${base(instanceId)}/server/${path}`, { method: 'POST', json });

  const doDeploy = async () => {
    setConfirm(null);
    const ok = await action.run(() => post('deploy', {
      domain: str('domain'), email: str('email'), tls: str('tls'), ...(str('trustedProxy') ? { trustedProxy: str('trustedProxy'), bind: '0.0.0.0' } : {}),
      ownerEmail: str('ownerEmail'), ownerName: str('ownerName'), ownerPassword: String(v.ownerPassword), confirm: true,
    }));
    if (ok) { set('ownerPassword', ''); reload(); }
  };
  const doUpgrade = async () => {
    setConfirm(null);
    await action.run(() => post('upgrade', { ...(str('server') ? { server: str('server') } : {}), ...(str('dashboard') ? { dashboard: str('dashboard') } : {}), confirm: true }));
    reload();
  };
  const backup = async () => {
    const r = await action.run(() => post<{ file: string; volume: string }>('backup', {}));
    if (r) setOut(t('server.backupDone', r));
  };
  const logs = async (service: string) => {
    const r = await action.run(() => apiFetch<{ logs: string }>(`${base(instanceId)}/server/logs?service=${service}`));
    if (r) setOut(r.logs);
  };

  if (!data) return <p className={`text-sm ${error ? 'text-hud-danger' : 'text-hud-muted'}`}>{error ? errText(t, error) : t('loading')}</p>;
  return (
    <div className="flex max-w-2xl flex-col gap-3">
      {data.deploy && (
        <p role="status" className={`text-sm ${data.deploy.status === 'failed' ? 'text-hud-danger' : data.deploy.status === 'completed' ? 'text-hud-ok' : 'text-hud-warn'}`}>
          {t(`server.status_${data.deploy.status}`, { step: t(`server.step_${data.deploy.step}`) })}{data.deploy.code ? ` · ${errText(t, data.deploy.code)}` : ''}
        </p>)}
      {action.error && <p role="alert" className="text-sm text-hud-danger">{errText(t, action.error)}</p>}
      {data.deployed && (
        <>
          <p className="text-sm">{t('server.where', { domain: data.domain, host: data.host })}</p>
          <ul>
            {(data.containers ?? []).map((c) => (
              <li key={c.name} className="flex flex-wrap items-center gap-2 border-t border-hud-border/50 py-1.5 first:border-0 text-sm">
                <span>{c.name}</span><span className={c.state === 'running' ? 'text-hud-ok' : 'text-hud-danger'}>{c.state}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-hud-muted">{c.image}</span>
                <Button onClick={() => void logs(c.name)}>{t('server.logs')}</Button>
              </li>))}
          </ul>
          <div className="flex flex-wrap items-end gap-2">
            <Fields fields={[{ key: 'server', type: 'text' }, { key: 'dashboard', type: 'text' }]} values={v} onChange={set} />
            <Button disabled={action.busy || (!str('server') && !str('dashboard'))} onClick={() => setConfirm('upgrade')}>{t('server.upgrade')}</Button>
            <Button disabled={action.busy} onClick={() => void backup()}>{t('server.backup')}</Button>
          </div>
          <p className="text-xs text-hud-muted">{t('server.current', data.versions ?? {})}</p>
        </>)}
      {data.mode === 'existing' && <p className="text-sm text-hud-muted">{t('server.existing')}</p>}
      {data.mode === 'deploy' && !data.deployed && !running || (data.deploy?.status === 'failed') ? (
        <form className="flex flex-col gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); setConfirm('deploy'); }}>
          <p className="text-sm text-hud-muted">{t('server.help')}</p>
          <Fields
            fields={[{ key: 'domain', type: 'text', required: true }, { key: 'email', type: 'text', required: true }, { key: 'tls', type: 'select', required: true, options: ['traefik', 'external'].map((value) => ({ value, label: t(`server.tls_${value}`) })) },
              ...(str('tls') === 'external' ? [{ key: 'trustedProxy', type: 'text' as const }] : []), { key: 'ownerEmail', type: 'text', required: true }, { key: 'ownerName', type: 'text' }, { key: 'ownerPassword', type: 'password', required: true }]}
            values={v} onChange={set} />
          <Button type="submit" variant="primary" className="self-start" disabled={action.busy}>{t('server.deploy')}</Button>
        </form>) : null}
      {confirm && (
        <Modal title={t(`server.${confirm}`)}>
          <p className="text-sm">{t(`server.confirm_${confirm}`)}</p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setConfirm(null)}>{t('cancel')}</Button>
            <Button variant="primary" autoFocus onClick={() => void (confirm === 'deploy' ? doDeploy() : doUpgrade())}>{t('confirm')}</Button>
          </div>
        </Modal>)}
      {out !== null && (
        <div className="flex flex-col gap-1">
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded border border-hud-border p-2 text-xs">{out}</pre>
          <Button className="self-start" onClick={() => setOut(null)}>{t('close')}</Button>
        </div>)}
    </div>
  );
}
