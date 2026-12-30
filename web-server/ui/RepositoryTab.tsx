import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, RepoPicker, inputClass, type RepoSelection } from '@ologicos/sdk';
import { base, errCode, usePolled } from './api';

interface Link { source: string; repo: string; ref: string; sha: string; subdir: string; files: number; at: string }

/** Publication d'un dépôt GitHub / Gitea dans la source du site (action explicite). */
export default function RepositoryTab({ id }: { id: string }) {
  const { t } = useTranslation('mod:web-server');
  const { data, reload } = usePolled<{ link: Link | null }>(`${base}/instances/${id}/repository`, 30_000);
  const [picked, setPicked] = useState<RepoSelection>({ source: '', repo: '', ref: '' });
  const [subdir, setSubdir] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const link = data?.link ?? null;

  const publish = async (path: string, json: object) => {
    setBusy(true); setMsg(null);
    try {
      const r = await apiFetch<{ link: Link }>(`${base}/instances/${id}/repository${path}`, { method: 'POST', json });
      setMsg({ ok: true, text: t('repository.done', { count: r.link.files }) });
      await reload();
    } catch (e) { setMsg({ ok: false, text: t(`errors.${errCode(e)}`, { defaultValue: errCode(e) }) }); }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-3 p-3 text-sm" data-testid="web-repository">
      <p className="text-xs text-hud-muted">{t('repository.hint')}</p>
      {link && (
        <div className="flex flex-wrap items-center gap-3 rounded border border-hud-border p-2" data-testid="web-repository-link">
          <span className="font-mono">{link.repo} · {link.ref} @ {link.sha.slice(0, 7)}{link.subdir ? ` · ${link.subdir}` : ''}</span>
          <span className="text-xs text-hud-muted">{new Date(link.at).toLocaleString()}</span>
          <Button variant="primary" data-testid="web-repository-redeploy" disabled={busy} onClick={() => void publish('/redeploy', {})}>{t('repository.redeploy')}</Button>
        </div>)}
      <RepoPicker moduleId="web-server" value={picked} disabled={busy} onChange={setPicked} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-64 flex-col gap-1"><span className="hud-label">{t('repository.subdir')}</span>
          <input className={inputClass} value={subdir} disabled={busy} placeholder="dist" data-testid="web-repository-subdir" onChange={(e) => setSubdir(e.target.value)} /></label>
        <Button variant="primary" data-testid="web-repository-publish" disabled={busy || !picked.source || !picked.repo}
          onClick={() => void publish('', { source: picked.source, repo: picked.repo, ...(picked.ref ? { ref: picked.ref } : {}), ...(subdir.trim() ? { subdir: subdir.trim() } : {}) })}>{busy ? t('repository.publishing') : t('repository.publish')}</Button>
      </div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-hud-ok' : 'text-hud-danger'}>{msg.text}</p>}
    </div>
  );
}
