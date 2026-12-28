import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, HudPanel, inputClass } from '@ologicos/sdk';
import { API } from './useDevice';

/** Faire sonner le téléphone ou lui envoyer un message ; en attente s'il n'est pas joignable. */
export function Commands({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:mobile-devices');
  const [text, setText] = useState('');
  const [result, setResult] = useState<'delivered' | 'queued' | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (path: 'ring' | 'message', json?: { text: string }) => {
    setBusy(true); setResult(null);
    try {
      const out = await apiFetch<{ delivered: boolean }>(`${API}/instances/${instanceId}/${path}`, { method: 'POST', json });
      setResult(out.delivered ? 'delivered' : 'queued');
      if (json) setText('');
    } catch { setResult('failed'); } finally { setBusy(false); }
  };
  return (
    <HudPanel title={t('commands.title')} collapsible defaultOpen={false}>
      <div className="flex flex-col gap-3 text-sm">
        <div><Button disabled={busy} onClick={() => void send('ring')}>{t('commands.ring')}</Button></div>
        <label className="flex flex-col gap-1">
          <span className="hud-label">{t('commands.message')}</span>
          <textarea className={inputClass} rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <div><Button variant="primary" disabled={busy || !text.trim()} onClick={() => void send('message', { text: text.trim() })}>{t('commands.send')}</Button></div>
        {result && <p role="status" className={result === 'failed' ? 'text-hud-danger' : 'text-hud-muted'}>{t(`commands.${result}`)}</p>}
      </div>
    </HudPanel>
  );
}
