import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, HudPanel } from '@ologicos/sdk';
import { APK_URL } from './release';
import { API, type DeviceState } from './useDevice';

/** Nouvelle version de l'application : envoi au téléphone, ou installation manuelle pour une version trop ancienne. */
export function Update({ instanceId, update, canSend }: { instanceId: string; update: NonNullable<DeviceState['update']>; canSend: boolean }) {
  const { t } = useTranslation('mod:mobile-devices');
  const [result, setResult] = useState<'delivered' | 'queued' | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setResult(null);
    try {
      const out = await apiFetch<{ delivered: boolean }>(`${API}/instances/${instanceId}/update`, { method: 'POST' });
      setResult(out.delivered ? 'delivered' : 'queued');
    } catch { setResult('failed'); } finally { setBusy(false); }
  };
  return (
    <HudPanel title={t('update.title')} collapsible defaultOpen={false}>
      <div className="flex flex-col gap-3 text-sm">
        <p>{t('update.available', { version: update.latest })}</p>
        {!update.supported && (
          <p className="text-hud-muted">
            {t('update.tooOld')} <a className="text-hud-primary underline" href={APK_URL} target="_blank" rel="noreferrer">{t('pairing.getApp')}</a>
          </p>
        )}
        {update.supported && canSend && <div><Button variant="primary" disabled={busy} onClick={() => void send()}>{t('update.action')}</Button></div>}
        {result && <p role="status" className={result === 'failed' ? 'text-hud-danger' : 'text-hud-muted'}>{t(`update.${result}`)}</p>}
      </div>
    </HudPanel>
  );
}
