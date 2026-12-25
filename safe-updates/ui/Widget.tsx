import { useTranslation } from 'react-i18next';
import { statusTone, useSafeUpdates } from './api';

export default function Widget() {
  const { t } = useTranslation('mod:safe-updates');
  const { targets, runs, error } = useSafeUpdates();
  const last = runs[0];
  return (
    <div className="flex flex-col gap-1 p-3 text-sm text-hud-text">
      {error && <p role="alert" className="text-hud-danger">{t('loadError')}</p>}
      <p className="text-hud-muted">{t('widget.targets', { count: targets.length })}</p>
      {last ? (
        <p className="truncate">{last.targetName} — <span className={statusTone[last.status]}>{t(`status.${last.status}`)}</span></p>
      ) : <p className="text-hud-muted">{t('widget.none')}</p>}
    </div>
  );
}
