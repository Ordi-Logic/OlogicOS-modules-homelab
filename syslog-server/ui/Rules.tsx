import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, inputClass, useAuthRole } from '@ologicos/sdk';
import { base, errCode, usePolled, type Rule } from './api';

type Draft = Omit<Rule, 'id'> & { id?: string };
const NEW: Draft = { name: '', enabled: true, maxSeverity: 7, source: '', app: '', contains: '', fwAction: '', threshold: 1, windowSec: 60, cooldownSec: 300 };
const TEXT = ['source', 'app', 'contains'] as const;
const NUM = ['threshold', 'windowSec', 'cooldownSec'] as const;

export function Rules({ id }: { id: string }) {
  const { t } = useTranslation('mod:syslog-server');
  const canEdit = useAuthRole(['admin', 'operator']);
  const { data, error, reload } = usePolled<{ rules: Rule[] }>(`${base}/instances/${id}/rules`, 0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); setDraft(null); await reload(); } catch (e) { setErr(errCode(e)); } };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const { id: ruleId, ...body } = draft;
    void run(() => apiFetch(`${base}/instances/${id}/rules${ruleId ? `/${ruleId}` : ''}`, { method: ruleId ? 'PUT' : 'POST', json: body }));
  };
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const code = err ?? error;
  return (
    <div className="flex flex-col gap-3 p-3" data-testid="syslog-rules">
      <p className="text-sm text-hud-muted">{t('rules.intro')}</p>
      {code && <p className="text-sm text-hud-danger" role="alert">{t(`errors.${code}`, { defaultValue: code })}</p>}
      <ul className="flex flex-col gap-1">
        {(data?.rules ?? []).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-md border border-hud-border p-2 text-sm">
            <span className="font-medium">{r.name}</span>
            <span className="text-xs text-hud-muted">{t('rules.summary', { threshold: r.threshold, windowSec: r.windowSec })}{r.enabled ? '' : ` · ${t('rules.off')}`}</span>
            {canEdit && <span className="ml-auto flex gap-2"><Button onClick={() => setDraft({ ...r })}>{t('rules.edit')}</Button><Button onClick={() => void run(() => apiFetch(`${base}/instances/${id}/rules/${r.id}`, { method: 'DELETE' }))}>{t('rules.delete')}</Button></span>}
          </li>
        ))}
      </ul>
      {data && data.rules.length === 0 && <p className="text-sm text-hud-muted">{t('rules.none')}</p>}
      {canEdit && !draft && <div><Button variant="primary" onClick={() => setDraft({ ...NEW })} data-testid="syslog-rule-add">{t('rules.add')}</Button></div>}
      {draft && (
        <form onSubmit={submit} className="grid gap-2 rounded-md border border-hud-border p-2 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">{t('rules.name')} *<input className={inputClass} value={draft.name} onChange={(e) => set('name', e.target.value)} data-testid="syslog-rule-name" /></label>
          <label className="flex flex-col gap-1 text-sm">{t('rules.maxSeverity')}
            <select className={inputClass} value={draft.maxSeverity} onChange={(e) => set('maxSeverity', Number(e.target.value))}>
              <option value={7}>{t('logs.allSeverities')}</option>{[0, 1, 2, 3, 4, 5, 6].map((s) => <option key={s} value={s}>{t('logs.atLeast', { level: t(`severity.${s}`) })}</option>)}</select></label>
          {TEXT.map((k) => <label key={k} className="flex flex-col gap-1 text-sm">{t(`rules.${k}`)}<input className={inputClass} value={draft[k]} onChange={(e) => set(k, e.target.value)} data-testid={`syslog-rule-${k}`} /></label>)}
          <label className="flex flex-col gap-1 text-sm">{t('rules.fwAction')}
            <select className={inputClass} value={draft.fwAction} onChange={(e) => set('fwAction', e.target.value as Draft['fwAction'])}>
              <option value="">{t('logs.anyAction')}</option><option value="block">{t('logs.actions.block')}</option><option value="pass">{t('logs.actions.pass')}</option></select></label>
          {NUM.map((k) => <label key={k} className="flex flex-col gap-1 text-sm">{t(`rules.${k}`)}<input className={inputClass} type="number" value={draft[k]} onChange={(e) => set(k, Number(e.target.value))} /></label>)}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.enabled} onChange={(e) => set('enabled', e.target.checked)} />{t('rules.enabled')}</label>
          <div className="flex gap-2 md:col-span-2"><Button variant="primary" type="submit" disabled={!draft.name.trim()}>{t('rules.save')}</Button><Button onClick={() => setDraft(null)}>{t('rules.cancel')}</Button></div>
        </form>
      )}
    </div>
  );
}
