// HTTPS de l'interface OlogicOS (réglage du cœur, administrateurs).
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, inputClass } from '@ologicos/sdk';
import { useAction } from './useCerts';

interface State { certificateId: string | null; port: number; listening: boolean; notAfter: string | null; error: string | null }

export default function Https() {
  const { t, i18n } = useTranslation('mod:certificates');
  const [state, setState] = useState<State | null>(null);
  const [certs, setCerts] = useState<{ id: string; label: string }[]>([]);
  const [chosen, setChosen] = useState('');
  const { run, busy, error } = useAction();
  const load = useCallback(async () => {
    const [s, v] = await Promise.all([apiFetch<State>('/api/system/https'), apiFetch<{ credentials: { id: string; label: string; type: string }[] }>('/api/vault/credentials')]);
    setState(s); setChosen(s.certificateId ?? '');
    setCerts(v.credentials.filter((c) => c.type === 'certificate'));
  }, []);
  useEffect(() => { void run(load); }, [run, load]);
  const save = () => run(async () => { await apiFetch('/api/system/https', { method: 'PUT', json: { certificateId: chosen || null } }); await load(); }, { success: true });
  return (
    <div className="flex max-w-xl flex-col gap-3 text-sm">
      <p className="text-hud-muted">{t('https.intro')}</p>
      <label className="flex flex-col gap-1">{t('https.certificate')}
        <select className={inputClass} value={chosen} onChange={(e) => setChosen(e.target.value)}>
          <option value="">{t('https.disabled')}</option>
          {certs.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      {state?.listening && (
        <p className="text-hud-ok">{t('https.listening', { port: state.port, date: state.notAfter ? new Date(state.notAfter).toLocaleDateString(i18n.language) : '—' })}</p>)}
      {state?.error && <p role="alert" className="text-hud-danger">{t(`errors.${state.error}`, { defaultValue: state.error })}</p>}
      {error && <p role="alert" className="text-hud-danger">{t(`errors.${error}`, { defaultValue: error })}</p>}
      <div><Button variant="primary" disabled={busy || !state} onClick={() => void save()}>{t('save')}</Button></div>
    </div>
  );
}
