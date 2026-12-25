import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, useAuthRole } from '@ologicos/sdk';
import AddTarget from './AddTarget';
import { ACTIVE, B, codeOf, statusTone, useSafeUpdates, type Run, type Target } from './api';

const stepTone = { running: 'text-hud-primary', ok: 'text-hud-ok', skipped: 'text-hud-muted', error: 'text-hud-danger' };
type Ask = { kind: 'start' | 'rollback' | 'snapshot' | 'target'; id: string; name: string };

export default function Workspace() {
  const { t, i18n } = useTranslation('mod:safe-updates');
  const { targets, runs, error, reload } = useSafeUpdates();
  const canAct = useAuthRole(['admin', 'operator']);
  const isAdmin = useAuthRole(['admin']);
  const [adding, setAdding] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [scope, setScope] = useState<'security' | 'all'>('security');
  const [reboot, setReboot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const activeOf = (target: Target) => runs.some((r) => r.targetId === target._id && ACTIVE.includes(r.status));

  const confirm = async () => {
    if (!ask) return;
    setBusy(true); setFailure(null);
    try {
      if (ask.kind === 'start') await apiFetch(`${B}/runs`, { method: 'POST', body: JSON.stringify({ targetId: ask.id, scope, reboot }) });
      else if (ask.kind === 'rollback') await apiFetch(`${B}/runs/${ask.id}/rollback`, { method: 'POST' });
      else if (ask.kind === 'snapshot') await apiFetch(`${B}/runs/${ask.id}/snapshot`, { method: 'DELETE' });
      else await apiFetch(`${B}/targets/${ask.id}`, { method: 'DELETE' });
      setAsk(null); setReboot(false);
      await reload();
    } catch (e) { setFailure(codeOf(e)); } finally { setBusy(false); }
  };
  const open = (next: Ask) => { setFailure(null); setAsk(next); };

  const dialog = (id: string) => ask && ask.id === id && (
    <div role="group" aria-label={t(`ask.${ask.kind}.title`)} className="flex flex-col gap-2 border border-hud-accent bg-hud-surface p-3 text-sm">
      <p className={ask.kind === 'rollback' ? 'text-hud-danger' : 'text-hud-warn'}>{t(`ask.${ask.kind}.text`, { name: ask.name })}</p>
      {ask.kind === 'start' && (
        <div className="flex flex-wrap items-center gap-4">
          {(['security', 'all'] as const).map((s) => (
            <label key={s} className="flex items-center gap-1"><input type="radio" checked={scope === s} onChange={() => setScope(s)} />{t(`scope.${s}`)}</label>
          ))}
          <label className="flex items-center gap-1"><input type="checkbox" checked={reboot} onChange={(e) => setReboot(e.target.checked)} />{t('reboot')}</label>
        </div>
      )}
      {failure && <p role="alert" className="text-hud-danger">{t(`errors.${failure}`, { defaultValue: failure })}</p>}
      <div className="flex gap-2">
        <Button disabled={busy} onClick={() => void confirm()}>{t(`ask.${ask.kind}.title`)}</Button>
        <Button disabled={busy} onClick={() => setAsk(null)}>{t('cancel')}</Button>
      </div>
    </div>
  );

  const card = (run: Run) => (
    <li key={run._id} className="flex flex-col gap-2 border border-hud-accent bg-hud-surface p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{run.targetName}</span>
        <span className={statusTone[run.status]}>{t(`status.${run.status}`)}</span>
        <span className="ml-auto text-xs text-hud-muted">{t(`scope.${run.scope}`)} · {new Date(run.startedAt).toLocaleString(i18n.language)}{run.by ? ` · ${run.by}` : ''}</span>
      </div>
      <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {run.steps.map((s) => <li key={s.id} className={stepTone[s.state]}>{t(`steps.${s.id}`)} : {t(s.info?.pending === true ? 'stepState.rebootPending' : `stepState.${s.state}`)}</li>)}
      </ol>
      {run.error && <p className="text-hud-danger">{t(`errors.${run.error}`, { defaultValue: run.error })}</p>}
      {run.steps.filter((s) => s.state === 'error' && s.info?.detail !== undefined).map((s) => (
        <pre key={s.id} className="max-h-40 overflow-auto whitespace-pre-wrap text-xs text-hud-muted">{Array.isArray(s.info?.detail) ? s.info.detail.join('\n') : String(s.info?.detail)}</pre>
      ))}
      {run.snapshot && !ACTIVE.includes(run.status) && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-hud-muted">{t('snapshot', { name: run.snapshot.name })}</span>
          {isAdmin && run.snapshot.ready && ['failed', 'interrupted'].includes(run.status) && <Button onClick={() => open({ kind: 'rollback', id: run._id, name: run.targetName })}>{t('ask.rollback.title')}</Button>}
          {isAdmin && <Button onClick={() => open({ kind: 'snapshot', id: run._id, name: run.snapshot!.name })}>{t('ask.snapshot.title')}</Button>}
        </div>
      )}
      {dialog(run._id)}
    </li>
  );

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-4 text-hud-text">
      {error && <p role="alert" className="text-hud-danger">{t('loadError')}</p>}
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold text-hud-primary">{t('targets.title')}</h2>
        {canAct && <Button onClick={() => setAdding((v) => !v)}>{adding ? t('cancel') : t('targets.add')}</Button>}
      </div>
      {adding && <AddTarget onDone={() => { setAdding(false); void reload(); }} />}
      {!targets.length && <p className="text-sm text-hud-muted">{t('targets.empty')}</p>}
      <ul className="flex flex-col gap-2">
        {targets.map((target) => (
          <li key={target._id} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 border border-hud-accent bg-hud-surface p-2 text-sm">
              <span className="flex-1">{target.name} <span className="text-xs text-hud-muted">{target.type} {target.vmid} · {target.hostName}</span></span>
              {canAct && <Button disabled={activeOf(target)} onClick={() => open({ kind: 'start', id: target._id, name: target.name })}>{t('ask.start.title')}</Button>}
              {canAct && <Button disabled={activeOf(target)} onClick={() => open({ kind: 'target', id: target._id, name: target.name })}>{t('ask.target.title')}</Button>}
            </div>
            {dialog(target._id)}
          </li>
        ))}
      </ul>
      <h2 className="text-sm font-semibold text-hud-primary">{t('runs.title')}</h2>
      {!runs.length && <p className="text-sm text-hud-muted">{t('runs.empty')}</p>}
      <ul className="flex flex-col gap-2">{runs.map(card)}</ul>
    </div>
  );
}
