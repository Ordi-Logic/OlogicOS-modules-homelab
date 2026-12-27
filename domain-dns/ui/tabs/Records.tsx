import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, HudPanel, inputClass } from '@ologicos/sdk';
import { base, errText, useAction, useResource, type Provider, type Rrset } from '../useDns';
import ConfirmDialog from '../components/ConfirmDialog';

interface Form { type: string; name: string; values: string; ttl: string; proxied: boolean; editing: boolean }
const PROXIABLE = new Set(['A', 'AAAA', 'CNAME']);

export default function Records({ instanceId, zone, provider, canAct }: { instanceId: string; zone: string; provider: Provider; canAct: boolean }) {
  return provider.dynamic
    ? <Dynamic instanceId={instanceId} zone={zone} provider={provider} canAct={canAct} />
    : <Editable instanceId={instanceId} zone={zone} provider={provider} canAct={canAct} />;
}

/** DynDNS / DuckDNS : aucune lecture ; DuckDNS permet d'écrire le TXT. */
function Dynamic({ instanceId, zone, provider, canAct }: { instanceId: string; zone: string; provider: Provider; canAct: boolean }) {
  const { t } = useTranslation('mod:domain-dns');
  const url = `${base(instanceId)}/zones/${encodeURIComponent(zone)}/records`;
  const [txt, setTxt] = useState('');
  const [done, setDone] = useState(false);
  const { run, busy, error } = useAction();
  if (!provider.types.includes('TXT')) return <p className="text-sm text-hud-muted">{t('records.updateOnly')}</p>;
  const act = async (fn: () => Promise<unknown>) => { setDone(false); setDone(await run(fn)); };
  return (
    <HudPanel title={t('records.title', { zone })}>
      <p className="mb-2 text-sm text-hud-muted">{t('records.txtOnly')}</p>
      {canAct && (
        <div className="flex flex-wrap items-end gap-2">
          <input className={`${inputClass} min-w-48 flex-1`} aria-label="TXT" value={txt} onChange={(e) => setTxt(e.target.value)} />
          <Button disabled={busy || !txt} onClick={() => void act(() => apiFetch(url, { method: 'PUT', json: { type: 'TXT', name: '@', values: [txt] } }))}>{t('records.writeTxt')}</Button>
          <Button disabled={busy} onClick={() => void act(() => apiFetch(`${url}?type=TXT&name=%40`, { method: 'DELETE' }))}>{t('records.clearTxt')}</Button>
        </div>)}
      {done && <p role="status" className="text-sm text-hud-ok">{t('records.done')}</p>}
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
    </HudPanel>
  );
}

function Editable({ instanceId, zone, provider, canAct }: { instanceId: string; zone: string; provider: Provider; canAct: boolean }) {
  const { t } = useTranslation('mod:domain-dns');
  const url = `${base(instanceId)}/zones/${encodeURIComponent(zone)}/records`;
  const { data, error: loadError, reload } = useResource<{ records: Rrset[] }>(url);
  const blank: Form = { type: provider.types[0] ?? 'A', name: '', values: '', ttl: '3600', proxied: false, editing: false };
  const [form, setForm] = useState<Form>(blank);
  const [filter, setFilter] = useState('');
  const [pending, setPending] = useState<Rrset | null>(null);
  const { run, busy, error } = useAction();
  const rows = useMemo(() => (data?.records ?? []).filter((r) => `${r.type} ${r.name} ${r.values.join(' ')}`.toLowerCase().includes(filter.toLowerCase())), [data, filter]);
  const relative = (name: string) => (name === zone ? '@' : name.slice(0, -(zone.length + 1)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = {
      type: form.type, name: form.name.trim(), values: form.values.split('\n').map((v) => (form.type === 'TXT' ? v : v.trim())).filter(Boolean), ttl: Number(form.ttl) || 3600,
      ...(provider.proxied && PROXIABLE.has(form.type) ? { proxied: form.proxied } : {}),
    };
    if (await run(() => apiFetch(url, { method: form.editing ? 'PUT' : 'POST', json: body }), { success: true })) { setForm(blank); reload(); }
  };
  const remove = async () => {
    if (!pending) return;
    await run(() => apiFetch(`${url}?type=${pending.type}&name=${encodeURIComponent(relative(pending.name))}`, { method: 'DELETE' }), { success: true });
    setPending(null); reload();
  };
  const writable = (r: Rrset) => canAct && !r.readOnly && provider.types.includes(r.type);

  return (
    <div className="flex flex-col gap-4" data-testid="dns-records">
      {canAct && (
        <HudPanel title={form.editing ? t('records.edit') : t('records.add')}>
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void submit(e)}>
            <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('records.type')}</span>
              <select className={inputClass} value={form.type} disabled={form.editing} onChange={(e) => setForm({ ...form, type: e.target.value })}>{provider.types.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="flex min-w-32 flex-1 flex-col gap-1 text-sm"><span className="hud-label">{t('records.name')}</span><input className={inputClass} value={form.name} disabled={form.editing} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="@ / nas" required /></label>
            <label className="flex min-w-48 flex-[2] flex-col gap-1 text-sm"><span className="hud-label">{t('records.values')}</span><textarea className={inputClass} rows={2} value={form.values} onChange={(e) => setForm({ ...form, values: e.target.value })} required /></label>
            <label className="flex w-28 flex-col gap-1 text-sm"><span className="hud-label">{t('records.ttl')}</span><input className={inputClass} type="number" min={1} max={86400} value={form.ttl} onChange={(e) => setForm({ ...form, ttl: e.target.value })} /></label>
            {provider.proxied && PROXIABLE.has(form.type) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.proxied} onChange={(e) => setForm({ ...form, proxied: e.target.checked })} />{t('records.proxied')}</label>}
            <Button type="submit" variant="primary" disabled={busy || !form.name.trim() || !form.values.trim()}>{form.editing ? t('save') : t('records.addBtn')}</Button>
            {form.editing && <Button type="button" onClick={() => setForm(blank)}>{t('cancel')}</Button>}
          </form>
        </HudPanel>)}
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
      <HudPanel title={t('records.title', { zone })}>
        <input className={`${inputClass} mb-2 w-full`} aria-label={t('records.search')} placeholder={t('records.search')} value={filter} onChange={(e) => setFilter(e.target.value)} />
        {data === null ? <p className="text-sm text-hud-muted">{t('loading')}</p> : data === undefined ? <p role="alert" className="text-sm text-hud-danger">{errText(t, loadError)}</p> : rows.length === 0 ? <p className="text-sm text-hud-muted">{t('records.empty')}</p> : (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="hud-label"><tr><th className="p-1">{t('records.type')}</th><th className="p-1">{t('records.name')}</th><th className="p-1">{t('records.values')}</th><th className="p-1">{t('records.ttl')}</th>{canAct && <th className="p-1" />}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.name}|${r.type}|${i}`} className="border-t border-hud-border/50" data-testid="dns-record-row">
                    <td className="p-1 text-hud-primary">{r.type}</td>
                    <td className="max-w-56 truncate p-1" title={r.name}>{r.name}</td>
                    <td className="max-w-80 p-1">{r.values.map((v) => <span key={v} className="block truncate" title={v}>{v}</span>)}</td>
                    <td className="p-1 tabular-nums">{r.ttl}</td>
                    {canAct && (
                      <td className="whitespace-nowrap p-1 text-right">
                        {writable(r) ? (<>
                          <Button onClick={() => setForm({ type: r.type, name: relative(r.name), values: r.values.join('\n'), ttl: String(r.ttl), proxied: r.proxied === true, editing: true })}>{t('records.edit')}</Button>
                          <Button onClick={() => setPending(r)}>{t('records.delete')}</Button>
                        </>) : <span className="text-xs text-hud-muted">{t('records.readOnly')}</span>}
                      </td>)}
                  </tr>))}
              </tbody>
            </table>
          </div>)}
      </HudPanel>
      {pending && <ConfirmDialog title={t('records.confirmDelete')} warning={t('records.confirmDeleteText', { type: pending.type, name: pending.name })} confirmLabel={t('records.delete')} busy={busy} onConfirm={() => void remove()} onCancel={() => setPending(null)} />}
    </div>
  );
}
