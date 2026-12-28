import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, Modal, inputClass } from '@ologicos/sdk';
import { API } from './useDevice';

/** Fournisseur du fond de carte (admin). */
export function MapSettings({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('mod:mobile-devices');
  const [value, setValue] = useState<{ tileUrl: string; attribution: string } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => { apiFetch<{ tileUrl: string; attribution: string }>(`${API}/settings`).then(setValue).catch(() => setError(true)); }, []);
  const save = async () => {
    setError(false);
    try { await apiFetch(`${API}/settings`, { method: 'PUT', json: value }); onClose(); } catch { setError(true); }
  };
  return (
    <Modal title={t('mapSettings.title')} onClose={onClose}>
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-hud-muted">{t('mapSettings.intro')}</p>
        {value && (['tileUrl', 'attribution'] as const).map((key) => (
          <label key={key} className="flex flex-col gap-1">
            <span className="hud-label">{t(`mapSettings.${key}`)}</span>
            <input className={inputClass} value={value[key]} onChange={(e) => setValue({ ...value, [key]: e.target.value })} />
          </label>
        ))}
        {error && <p role="alert" className="text-hud-danger">{t('mapSettings.failed')}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={!value} onClick={() => void save()}>{t('mapSettings.save')}</Button>
        </div>
      </div>
    </Modal>
  );
}
