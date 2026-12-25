import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, inputClass, useInstances } from '@ologicos/sdk';
import { B, codeOf } from './api';

interface Guest { vmid: number; name: string | null; node: string; type: 'qemu' | 'lxc'; template?: boolean }

/** Association d'un invité Proxmox à un hôte Linux. Un nom différent exige une confirmation explicite. */
export default function AddTarget({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation('mod:safe-updates');
  const { data: clusters = [] } = useInstances('proxmox-ve');
  const { data: hosts = [] } = useInstances('linux-host-monitor');
  const [cluster, setCluster] = useState('');
  const [guests, setGuests] = useState<Guest[]>([]);
  const [guest, setGuest] = useState('');
  const [host, setHost] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState<{ guest: string | null; host: string | null } | null>(null);

  useEffect(() => {
    setGuests([]); setGuest('');
    if (!cluster) return undefined;
    let live = true;
    apiFetch<{ snapshot: { guests?: Guest[] } | null }>(`/api/modules/proxmox-ve/instances/${cluster}/latest`)
      .then((r) => { if (live) setGuests((r.snapshot?.guests ?? []).filter((g) => !g.template)); })
      .catch(() => { if (live) setError('error'); });
    return () => { live = false; };
  }, [cluster]);
  useEffect(() => { setMismatch(null); setError(null); }, [cluster, guest, host]);

  const selected = guests.find((g) => `${g.type}/${g.vmid}` === guest);
  const submit = async (confirmMismatch: boolean) => {
    if (!selected) return;
    setBusy(true); setError(null);
    try {
      await apiFetch(`${B}/targets`, { method: 'POST', body: JSON.stringify({ proxmoxInstanceId: cluster, linuxInstanceId: host, node: selected.node, type: selected.type, vmid: selected.vmid, confirmMismatch }) });
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.message === 'NAME_MISMATCH') setMismatch(e.body.details as { guest: string | null; host: string | null });
      else setError(codeOf(e));
    } finally { setBusy(false); }
  };

  const select = (label: string, value: string, set: (v: string) => void, options: { v: string; l: string }[]) => (
    <label className="flex flex-col gap-1 text-xs text-hud-muted">{label}
      <select className={inputClass} value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{t('add.choose')}</option>
        {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
      </select>
    </label>
  );
  return (
    <section className="flex flex-col gap-2 border border-hud-accent bg-hud-surface p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        {select(t('add.cluster'), cluster, setCluster, clusters.map((i) => ({ v: i.id, l: i.name })))}
        {select(t('add.guest'), guest, setGuest, guests.map((g) => ({ v: `${g.type}/${g.vmid}`, l: `${g.name ?? g.vmid} (${g.type} ${g.vmid})` })))}
        {select(t('add.host'), host, setHost, hosts.map((i) => ({ v: i.id, l: i.name })))}
      </div>
      <p className="text-xs text-hud-warn">{t('add.selfWarning')}</p>
      {error && <p role="alert" className="text-sm text-hud-danger">{t(`errors.${error}`, { defaultValue: error })}</p>}
      {mismatch ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-hud-warn">
          <span className="flex-1">{t('add.mismatch', { guest: mismatch.guest ?? '—', host: mismatch.host ?? '—' })}</span>
          <Button disabled={busy} onClick={() => void submit(true)}>{t('add.confirm')}</Button>
        </div>
      ) : <Button className="self-start" disabled={busy || !selected || !host} onClick={() => void submit(false)}>{t('add.submit')}</Button>}
    </section>
  );
}
