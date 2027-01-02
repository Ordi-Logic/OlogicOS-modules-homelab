import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, apiFetch } from '@ologicos/sdk';
import { base, nameOf, type Entity } from '../useHomeAssistant';

/** Vignette d'une caméra via le proxy du backend ; `every` en secondes (0 = manuel). */
export default function CameraThumb({ instanceId, e, every }: { instanceId: string; e: Entity; every: number }) {
  const { t } = useTranslation('mod:home-assistant');
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    return apiFetch<{ dataUrl: string }>(`${base(instanceId)}/camera/${encodeURIComponent(e.entityId)}/snapshot`).then((r) => { setSrc(r.dataUrl); setError(false); }).catch(() => setError(true));
  }, [instanceId, e.entityId]);
  useEffect(() => {
    load();
    if (!every) return undefined;
    // Aucun rafraîchissement onglet masqué : pas de trafic inutile.
    const h = setInterval(() => { if (!document.hidden) load(); }, every * 1000);
    return () => clearInterval(h);
  }, [load, every]);
  return (
    <figure className="flex flex-col gap-1 rounded-md border border-hud-border bg-hud-surface p-2" data-testid="ha-camera">
      <div className="aspect-video overflow-hidden rounded bg-hud-surface-strong">
        {src ? <img src={src} alt={nameOf(e)} className="h-full w-full object-cover" /> : <p className="grid h-full place-items-center text-xs text-hud-muted">{error ? t('security.snapshotError') : t('loading')}</p>}
      </div>
      <figcaption className="flex items-center justify-between gap-2 text-xs"><span className="truncate">{nameOf(e)}</span>
        <Button className="px-2 py-0.5 text-xs" aria-label={`${t('security.refreshCamera')} ${nameOf(e)}`} onClick={load}>{t('refresh')}</Button></figcaption>
      {error && src && <span className="text-xs text-hud-warn">{t('security.snapshotError')}</span>}
    </figure>
  );
}
