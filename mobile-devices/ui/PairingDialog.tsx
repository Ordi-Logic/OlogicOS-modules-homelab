import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, Modal, inputClass } from '@ologicos/sdk';
import { API } from './useDevice';

/** APK signés publiés sous les tags `android-v*`. */
const APK_URL = 'https://github.com/Ordi-Logic/OlogicOS/releases?q=android&expanded=true';

export function PairingDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation('mod:mobile-devices');
  const [url, setUrl] = useState(window.location.origin);
  const [code, setCode] = useState<{ qr: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const generate = async () => {
    setBusy(true); setError(null); setCode(null);
    try { setCode(await apiFetch(`${API}/pairing`, { method: 'POST', json: { url } })); }
    catch (e) { setError(e instanceof ApiError && e.status === 400 ? 'pairing.badUrl' : 'pairing.failed'); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={t('pairing.title')} onClose={onClose}>
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-hud-muted">{t('pairing.intro')}</p>
        <a className="text-hud-primary underline" href={APK_URL} target="_blank" rel="noreferrer">{t('pairing.getApp')}</a>
        <label className="flex flex-col gap-1">
          <span className="hud-label">{t('pairing.url')}</span>
          <input className={inputClass} value={url} onChange={(e) => { setUrl(e.target.value); setCode(null); }} />
        </label>
        <Button variant="primary" disabled={busy || !url} onClick={() => void generate()}>{t('pairing.generate')}</Button>
        {error && <p role="alert" className="text-hud-danger">{t(error)}</p>}
        {code && (
          <div className="flex flex-col items-center gap-2">
            <img src={code.qr} alt={t('pairing.qrAlt')} width={320} height={320} className="rounded-md" />
            <p className="text-xs text-hud-muted">{t('pairing.expires', { time: new Date(code.expiresAt).toLocaleTimeString(i18n.language) })}</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
