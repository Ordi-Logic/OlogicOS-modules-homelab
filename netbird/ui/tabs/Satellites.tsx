import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button } from '@ologicos/sdk';
import { Fields, type Value } from '../components/Fields';
import Secret from '../components/Secret';
import { base, errText, useAction } from '../useNetbird';
import type { Lists } from '../defs';

export default function Satellites({ instanceId, lists }: { instanceId: string; lists: Lists }) {
  const { t } = useTranslation('mod:netbird');
  const master = useAction();
  const gateway = useAction();
  const [urls, setUrls] = useState<{ peer: string; url: string }[] | null>(null);
  const [v, setV] = useState<Record<string, Value>>({ name: '', peerId: '', cidr: '' });
  const [done, setDone] = useState(false);
  const prepare = async () => {
    const r = await master.run(() => apiFetch<{ masterUrls: { peer: string; url: string }[] }>(`${base(instanceId)}/satellite/master-access`, { method: 'POST', json: {} }));
    if (r) setUrls(r.masterUrls);
  };
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setDone(false);
    const r = await gateway.run(() => apiFetch(`${base(instanceId)}/satellite/gateway`, { method: 'POST', json: { name: String(v.name).trim(), peerId: v.peerId, cidr: String(v.cidr).trim() } }));
    if (r) setDone(true);
  };
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <section className="flex flex-col gap-2">
        <h4 className="hud-label">{t('satellites.masterTitle')}</h4>
        <ol className="list-decimal pl-5 text-sm text-hud-muted">{[1, 2, 3, 4].map((n) => <li key={n}>{t(`satellites.master${n}`)}</li>)}</ol>
        <Button className="self-start" disabled={master.busy} onClick={() => void prepare()}>{t('satellites.prepare')}</Button>
        {master.error && <p role="alert" className="text-sm text-hud-danger">{errText(t, master.error)}</p>}
        {urls && urls.length === 0 && <p role="status" className="text-sm text-hud-warn">{t('satellites.noMaster')}</p>}
        {urls?.map((u) => <Secret key={u.url} label={u.peer} value={u.url} />)}
      </section>
      <section className="flex flex-col gap-2">
        <h4 className="hud-label">{t('satellites.gatewayTitle')}</h4>
        <p className="text-sm text-hud-muted">{t('satellites.gatewayHelp')}</p>
        <form className="flex flex-col gap-3" onSubmit={(e) => void create(e)}>
          <Fields fields={[{ key: 'name', type: 'text', required: true }, { key: 'peerId', type: 'select', required: true, options: lists.peers.map((p) => ({ value: String(p.id), label: String(p.name) })) }, { key: 'cidr', type: 'text', required: true }]} values={v} onChange={(k, value) => setV((c) => ({ ...c, [k]: value }))} />
          <Button type="submit" className="self-start" disabled={gateway.busy}>{t('satellites.create')}</Button>
        </form>
        {gateway.error && <p role="alert" className="text-sm text-hud-danger">{errText(t, gateway.error)}</p>}
        {done && <p role="status" className="text-sm text-hud-ok">{t('satellites.created')}</p>}
      </section>
    </div>
  );
}
