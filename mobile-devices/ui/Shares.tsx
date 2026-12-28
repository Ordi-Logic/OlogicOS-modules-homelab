import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, HudPanel, inputClass } from '@ologicos/sdk';
import { API } from './useDevice';

type Access = 'read' | 'write';
type Share = { ref: string; folder: string; access: Access; name: string | null; effective: Access | 'none' };
type Data = { shares: Share[]; storages: { ref: string; name: string; access: Access }[] };

/** Stockages que ce téléphone peut parcourir depuis l'application (rien par défaut). */
export function Shares({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:mobile-devices');
  const [data, setData] = useState<Data | null>(null);
  const [ref, setRef] = useState('');
  const [folder, setFolder] = useState('');
  const [access, setAccess] = useState<Access>('read');
  const [error, setError] = useState<'load' | 'save' | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `${API}/instances/${instanceId}/shares`;

  useEffect(() => {
    let alive = true;
    apiFetch<Data>(url).then((r) => { if (alive) setData(r); }).catch(() => { if (alive) setError('load'); });
    return () => { alive = false; };
  }, [url]);

  const save = async (next: Pick<Share, 'ref' | 'folder' | 'access'>[]) => {
    setBusy(true); setError(null);
    try {
      setData(await apiFetch<Data>(url, { method: 'PUT', json: { shares: next.map(({ ref: r, folder: f, access: a }) => ({ ref: r, folder: f, access: a })) } }));
      setFolder('');
    } catch { setError('save'); } finally { setBusy(false); }
  };

  const selected = data?.storages.find((s) => s.ref === (ref || data.storages[0]?.ref));
  return (
    <HudPanel title={t('files.title')} collapsible defaultOpen={false}>
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-hud-muted">{t('files.intro')}</p>
        {data && data.shares.length === 0 && <p>{t('files.none')}</p>}
        {data?.shares.map((s, i) => (
          <div key={`${s.ref}/${s.folder}`} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 truncate">{s.name ?? t('files.unknown')}{s.folder && ` / ${s.folder}`} · {t(`files.${s.access}`)}</span>
            {s.effective !== s.access && <span className="text-hud-warn">{t(s.effective === 'none' ? 'files.blocked' : 'files.readOnlyForOwner')}</span>}
            <Button disabled={busy} onClick={() => void save(data.shares.filter((_, j) => j !== i))}>{t('files.remove')}</Button>
          </div>
        ))}
        {data && data.storages.length === 0 && <p className="text-hud-muted">{t('files.noStorage')}</p>}
        {data && selected && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="hud-label">{t('files.storage')}</span>
              <select className={inputClass} value={selected.ref} onChange={(e) => setRef(e.target.value)}>
                {data.storages.map((s) => <option key={s.ref} value={s.ref}>{s.name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="hud-label">{t('files.folder')}</span>
              <input className={inputClass} maxLength={1024} placeholder={t('files.folderHint')} value={folder} onChange={(e) => setFolder(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="hud-label">{t('files.access')}</span>
              <select className={inputClass} value={selected.access === 'read' ? 'read' : access} onChange={(e) => setAccess(e.target.value as Access)}>
                <option value="read">{t('files.read')}</option>
                {selected.access === 'write' && <option value="write">{t('files.write')}</option>}
              </select>
            </label>
            <div>
              <Button variant="primary" disabled={busy} onClick={() => void save([...data.shares, { ref: selected.ref, folder: folder.trim().replace(/^\/+|\/+$/g, ''), access: selected.access === 'read' ? 'read' : access }])}>{t('files.add')}</Button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-hud-danger">{t(error === 'load' ? 'files.loadError' : 'files.saveError')}</p>}
      </div>
    </HudPanel>
  );
}
