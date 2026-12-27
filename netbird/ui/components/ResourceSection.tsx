// Liste + formulaire génériques d'une ressource NetBird, décrits par `defs.ts`.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button } from '@ologicos/sdk';
import { base, errText, useAction, useResource } from '../useNetbird';
import type { Def, Item, Lists } from '../defs';
import { Fields, type Value } from './Fields';
import Modal from './Modal';
import Secret from './Secret';

export default function ResourceSection({ instanceId, def, lists, canWrite, parent }: { instanceId: string; def: Def; lists: Lists; canWrite: boolean; parent?: string }) {
  const { t } = useTranslation('mod:netbird');
  const query = parent ? `?parent=${encodeURIComponent(parent)}` : '';
  const url = `${base(instanceId)}/r/${def.resource}`;
  const { data, error, reload } = useResource<{ items: Item[] | Item }>(`${url}${query}`);
  const action = useAction();
  const [form, setForm] = useState<{ item: Item | null; values: Record<string, Value> } | null>(null);
  const [removing, setRemoving] = useState<Item | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const items: Item[] = data ? (Array.isArray(data.items) ? data.items : [data.items]) : [];
  const fields = def.fields?.(lists) ?? [];
  const creatable = def.ops.includes('create');
  const editable = def.ops.includes('update') || def.ops.includes('replace');
  const visible = form ? fields.filter((f) => !f.on || f.on === (form.item ? 'update' : 'create')) : [];

  const open = (item: Item | null) => { action.clear(); setForm({ item, values: def.fromItem?.(item) ?? {} }); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const ok = await action.run(async () => {
      const body = def.toBody!(form.values, form.item);
      const target = form.item && !def.ops.includes('replace') ? `${url}/${form.item.id}` : url;
      const r = await apiFetch<Record<string, unknown>>(`${target}${query}`, { method: form.item ? 'PUT' : 'POST', json: body });
      if (!form.item && def.secret && typeof r?.[def.secret] === 'string') setSecret(r[def.secret] as string);
      return true;
    }, { success: true });
    if (ok) { setForm(null); reload(); }
  };
  const remove = async () => {
    const ok = await action.run(async () => { await apiFetch(`${url}/${removing!.id}${query}`, { method: 'DELETE' }); return true; }, { success: true });
    if (ok) { setRemoving(null); reload(); }
  };
  const nameOf = (i: Item) => String(i.name ?? i.email ?? i.activity ?? i.id ?? '');

  return (
    <section className="flex flex-col gap-2" aria-label={t(`resources.${def.resource}`)}>
      <div className="flex items-center gap-2">
        <h4 className="hud-label">{t(`resources.${def.resource}`)}</h4>
        {canWrite && creatable && <Button className="ml-auto" onClick={() => open(null)}>{t('add')}</Button>}
      </div>
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
      {!data && !error && <p className="text-sm text-hud-muted">{t('loading')}</p>}
      {data && items.length === 0 && <p className="text-sm text-hud-muted">{t('none')}</p>}
      <ul>
        {items.map((i, index) => (
          <li key={String(i.id ?? index)} className="flex flex-wrap items-center gap-2 border-t border-hud-border/50 py-1.5 first:border-0">
            {!def.ops.includes('replace') && <span className="text-sm">{nameOf(i)}</span>}
            <span className="min-w-0 flex-1 truncate text-xs text-hud-muted">{def.detail?.(i, lists, t)}</span>
            {canWrite && editable && (def.canEdit?.(i) ?? true) && <Button onClick={() => open(i)}>{t('edit')}</Button>}
            {canWrite && def.ops.includes('remove') && <Button aria-label={`${t('remove')} ${nameOf(i)}`} onClick={() => { action.clear(); setRemoving(i); }}>{t('remove')}</Button>}
          </li>))}
      </ul>

      {form && (
        <Modal title={t(`resources.${def.resource}`)}>
          <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
            <Fields fields={visible} values={form.values} onChange={(k, v) => setForm((f) => f && { ...f, values: { ...f.values, [k]: v } })} />
            {action.error && <p role="alert" className="text-sm text-hud-danger">{errText(t, action.error)}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" onClick={() => setForm(null)}>{t('cancel')}</Button>
              <Button type="submit" variant="primary" disabled={action.busy}>{t('save')}</Button>
            </div>
          </form>
        </Modal>)}
      {removing && (
        <Modal title={t('confirmRemove')}>
          <p className="break-words text-sm">{t('confirmRemoveText', { name: nameOf(removing) })}</p>
          {action.error && <p role="alert" className="text-sm text-hud-danger">{errText(t, action.error)}</p>}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setRemoving(null)}>{t('cancel')}</Button>
            <Button variant="primary" disabled={action.busy} onClick={() => void remove()}>{t('remove')}</Button>
          </div>
        </Modal>)}
      {secret && (
        <Modal title={t('secretOnce')}>
          <Secret label={t(`resources.${def.resource}`)} value={secret} />
          <Button className="self-end" onClick={() => setSecret(null)}>{t('close')}</Button>
        </Modal>)}
    </section>
  );
}
