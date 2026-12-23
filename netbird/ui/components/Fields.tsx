import { useTranslation } from 'react-i18next';
import { inputClass } from '@ologicos/sdk';

export type Value = string | boolean | string[];
export interface Option { value: string; label: string }
export interface Field { key: string; type: 'text' | 'password' | 'number' | 'bool' | 'select' | 'multi' | 'area'; options?: Option[]; required?: boolean; on?: 'create' | 'update' }

export function Fields({ fields, values, onChange }: { fields: Field[]; values: Record<string, Value>; onChange: (key: string, v: Value) => void }) {
  const { t } = useTranslation('mod:netbird');
  return (
    <>
      {fields.map((f) => {
        const label = t(`fields.${f.key}`);
        const v = values[f.key];
        if (f.type === 'bool') {
          return <label key={f.key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v === true} onChange={(e) => onChange(f.key, e.target.checked)} />{label}</label>;
        }
        return (
          <label key={f.key} className="flex flex-col gap-1 text-sm"><span className="hud-label">{label}</span>
            {f.type === 'area' ? <textarea className={inputClass} rows={4} required={f.required} value={String(v ?? '')} onChange={(e) => onChange(f.key, e.target.value)} />
              : f.type === 'select' ? (
                <select className={inputClass} required={f.required} value={String(v ?? '')} onChange={(e) => onChange(f.key, e.target.value)}>
                  <option value="">—</option>
                  {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>)
              : f.type === 'multi' ? (
                <select multiple className={inputClass} value={Array.isArray(v) ? v : []} onChange={(e) => onChange(f.key, [...e.target.selectedOptions].map((o) => o.value))}>
                  {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>)
              : <input className={inputClass} type={f.type} autoComplete="off" required={f.required} value={String(v ?? '')} onChange={(e) => onChange(f.key, e.target.value)} />}
          </label>
        );
      })}
    </>
  );
}
