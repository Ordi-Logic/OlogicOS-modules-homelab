import { useTranslation } from 'react-i18next';
import { Button } from '@ologicos/sdk';

/** Valeur affichée une seule fois (clé, jeton, commande). */
export default function Secret({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation('mod:netbird');
  return (
    <div className="flex flex-col gap-1">
      <span className="hud-label">{label}</span>
      <pre className="overflow-auto whitespace-pre-wrap break-all rounded border border-hud-border p-2 text-xs">{value}</pre>
      <Button className="self-start" onClick={() => void navigator.clipboard?.writeText(value)}>{t('copy')}</Button>
    </div>
  );
}
