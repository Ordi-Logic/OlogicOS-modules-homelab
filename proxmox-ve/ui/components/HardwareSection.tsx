import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, HudPanel, inputClass } from '@ologicos/sdk';
import { del, errText, post, put, useAction, useCreateOptions, type GuestConfig, type GuestType, type Nic } from '../useProxmox';
import ConfirmDialog from './ConfirmDialog';
import Field from './Field';

interface Props { instanceId: string; node: string; type: GuestType; url: string; cfg: GuestConfig; canAct: boolean; onChanged: () => void }

function NicForm({ nic, type, bridges, disabled, onSubmit, onRemove }: { nic: Nic | null; type: GuestType; bridges: string[]; disabled: boolean; onSubmit: (body: Record<string, unknown>) => void; onRemove?: () => void }) {
  const { t } = useTranslation('mod:proxmox-ve');
  const initial = () => ({ bridge: nic?.bridge ?? '', vlan: nic?.vlan ? String(nic.vlan) : '', firewall: nic?.firewall ?? false, model: nic?.model ?? 'virtio', ip: nic ? nic.ip ?? '' : 'dhcp', gw: nic?.gw ?? '' });
  const [f, setF] = useState(initial);
  useEffect(() => setF(initial()), [JSON.stringify(nic)]); // eslint-disable-line react-hooks/exhaustive-deps
  const bridge = f.bridge || bridges[0] || '';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const extra = type === 'qemu' ? { model: f.model } : f.ip === 'manual' || f.ip === '' ? {} : { ip: f.ip, ...(f.ip !== 'dhcp' && f.gw ? { gw: f.gw } : {}) };
    onSubmit({ bridge, vlan: f.vlan ? Number(f.vlan) : nic ? null : undefined, firewall: f.firewall, ...extra });
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2 border-t border-hud-border/50 pt-2" aria-label={nic?.key ?? t('hardware.addNic')}>
      <span className="w-full text-xs text-hud-muted">{nic ? `${nic.key}${nic.mac ? ` · ${nic.mac}` : ''}` : t('hardware.addNic')}</span>
      <Field label={t('create.bridge')}><select className={inputClass} value={bridge} onChange={(e) => setF({ ...f, bridge: e.target.value })} disabled={disabled}>{[...new Set([...(nic?.bridge ? [nic.bridge] : []), ...bridges])].map((b) => <option key={b}>{b}</option>)}</select></Field>
      <Field label={t('create.vlan')}><input className={`${inputClass} w-24`} type="number" min={1} max={4094} value={f.vlan} onChange={(e) => setF({ ...f, vlan: e.target.value })} disabled={disabled} /></Field>
      {type === 'qemu'
        ? <Field label={t('create.nicModel')}><select className={inputClass} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} disabled={disabled}>{[...new Set([f.model, 'virtio', 'e1000', 'rtl8139', 'vmxnet3'])].map((m) => <option key={m}>{m}</option>)}</select></Field>
        : <>
          <Field label={t('create.address')}><input className={`${inputClass} w-44`} value={f.ip} placeholder={t('create.addressHint')} onChange={(e) => setF({ ...f, ip: e.target.value })} disabled={disabled} /></Field>
          <Field label={t('create.gw')}><input className={`${inputClass} w-36`} value={f.gw} onChange={(e) => setF({ ...f, gw: e.target.value })} disabled={disabled} /></Field>
        </>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.firewall} onChange={(e) => setF({ ...f, firewall: e.target.checked })} disabled={disabled} />{t('create.firewall')}</label>
      <Button type="submit" variant={nic ? undefined : 'primary'} disabled={disabled || !bridge}>{t(nic ? 'save' : 'hardware.add')}</Button>
      {onRemove && <Button type="button" disabled={disabled} onClick={onRemove}>{t('hardware.remove')}</Button>}
    </form>
  );
}

/** Disques, cartes réseau et lecteur CD d'une VM / d'un conteneur. */
/** Sections à hauteur naturelle : seule la fiche défile (une seule barre de défilement). */
const PANEL = 'shrink-0 [&>div]:overflow-visible';

export default function HardwareSection({ instanceId, node, type, url, cfg, canAct, onChanged }: Props) {
  const { t } = useTranslation('mod:proxmox-ve');
  const { options } = useCreateOptions(canAct ? instanceId : '', node);
  const { run, busy, error } = useAction();
  const [confirm, setConfirm] = useState<{ kind: 'detach' | 'purge' | 'nic'; key: string } | null>(null);
  const [disk, setDisk] = useState({ storage: '', size: '8', bus: 'scsi', path: '' });
  const [grow, setGrow] = useState<Record<string, string>>({});
  const [iso, setIso] = useState(cfg.cdrom?.volume ?? '');
  useEffect(() => setIso(cfg.cdrom?.volume ?? ''), [cfg.cdrom?.volume]);
  const storages = (type === 'lxc' ? options?.storages.rootdir : options?.storages.images)?.map((s) => s.storage) ?? [];
  const storage = disk.storage || storages[0] || '';
  const disabled = !canAct || busy;
  const apply = async (fn: () => Promise<unknown>) => { if (await run(fn, { success: true }) !== undefined) onChanged(); };
  const doConfirm = async () => {
    if (!confirm) return;
    await apply(() => del(`${url}/${confirm.kind === 'nic' ? 'net' : 'disks'}/${confirm.key}`));
    setConfirm(null);
  };
  const addDisk = (e: FormEvent) => {
    e.preventDefault();
    void apply(() => post(`${url}/disks`, { storage, sizeGiB: Number(disk.size), ...(type === 'lxc' ? { path: disk.path } : { bus: disk.bus }) }));
  };

  return (
    <>
      {error && <p role="alert" className="text-sm text-hud-danger">{t('actionError', { code: errText(t, error) })}</p>}
      <HudPanel title={t('hardware.disks')} collapsible defaultOpen={false} className={PANEL}>
        <div className="flex flex-col gap-2 p-3 text-sm" data-testid="proxmox-disks">
          {cfg.disks.map((d) => (
            <div key={d.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-hud-border/50 pt-2 first:border-0 first:pt-0">
              <span className="min-w-0 break-all">{d.key}{d.mountPath ? ` → ${d.mountPath}` : ''}<span className="ml-2 text-xs text-hud-muted">{d.volume}{d.size ? ` · ${d.size}` : ''}{d.boot ? ` · ${t('hardware.boot')}` : ''}</span></span>
              <span className="flex items-center gap-1">
                <input className={`${inputClass} w-20`} type="number" min={1} aria-label={t('hardware.addGiB', { key: d.key })} placeholder="+Gio" value={grow[d.key] ?? ''} onChange={(e) => setGrow({ ...grow, [d.key]: e.target.value })} disabled={disabled} />
                <Button disabled={disabled || !(Number(grow[d.key]) >= 1)} onClick={() => void apply(() => put(`${url}/disks/${d.key}`, { addGiB: Number(grow[d.key]) })).then(() => setGrow({ ...grow, [d.key]: '' }))}>{t('hardware.grow')}</Button>
                {!d.boot && <Button disabled={disabled} onClick={() => setConfirm({ kind: 'detach', key: d.key })}>{t('hardware.detach')}</Button>}
              </span>
            </div>))}
          {cfg.unused.map((d) => (
            <div key={d.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-hud-border/50 pt-2">
              <span className="min-w-0 break-all text-hud-warn">{d.key}<span className="ml-2 text-xs text-hud-muted">{d.volume}</span></span>
              <Button disabled={disabled} onClick={() => setConfirm({ kind: 'purge', key: d.key })}>{t('hardware.purge')}</Button>
            </div>))}
          <form onSubmit={addDisk} className="flex flex-wrap items-end gap-2 border-t border-hud-border pt-2">
            <Field label={t('create.storage')}><select className={inputClass} value={storage} onChange={(e) => setDisk({ ...disk, storage: e.target.value })} disabled={disabled}>{storages.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label={t('create.diskGiB')}><input className={`${inputClass} w-24`} type="number" min={1} value={disk.size} onChange={(e) => setDisk({ ...disk, size: e.target.value })} disabled={disabled} /></Field>
            {type === 'qemu'
              ? <Field label={t('create.bus')}><select className={inputClass} value={disk.bus} onChange={(e) => setDisk({ ...disk, bus: e.target.value })} disabled={disabled}>{['scsi', 'virtio', 'sata'].map((b) => <option key={b}>{b}</option>)}</select></Field>
              : <Field label={t('hardware.path')}><input className={inputClass} value={disk.path} placeholder="/data" onChange={(e) => setDisk({ ...disk, path: e.target.value })} disabled={disabled} /></Field>}
            <Button type="submit" variant="primary" disabled={disabled || !storage || !(Number(disk.size) >= 1) || (type === 'lxc' && !disk.path.startsWith('/'))}>{t('hardware.addDisk')}</Button>
          </form>
          {type === 'qemu' && <div className="flex flex-wrap items-end gap-2 border-t border-hud-border pt-2">
            <Field label={t('create.iso')}><select className={inputClass} value={iso} onChange={(e) => setIso(e.target.value)} disabled={disabled}>
              <option value="">{t('create.noIso')}</option>{[...new Set([...(cfg.cdrom?.volume ? [cfg.cdrom.volume] : []), ...(options?.isos ?? [])])].map((v) => <option key={v}>{v}</option>)}
            </select></Field>
            <Button disabled={disabled || iso === (cfg.cdrom?.volume ?? '')} onClick={() => void apply(() => put(`${url}/cdrom`, { volume: iso || null }))}>{t('hardware.insert')}</Button>
          </div>}
        </div>
      </HudPanel>

      <HudPanel title={t('hardware.network')} collapsible defaultOpen={false} className={PANEL}>
        <div className="flex flex-col gap-2 p-3" data-testid="proxmox-nics">
          {cfg.nics.map((n) => <NicForm key={n.key} nic={n} type={type} bridges={options?.bridges ?? []} disabled={disabled}
            onSubmit={(body) => void apply(() => put(`${url}/net/${n.key}`, body))} onRemove={() => setConfirm({ kind: 'nic', key: n.key })} />)}
          <NicForm key={`new-${cfg.nics.length}`} nic={null} type={type} bridges={options?.bridges ?? []} disabled={disabled} onSubmit={(body) => void apply(() => post(`${url}/net`, body))} />
        </div>
      </HudPanel>
      {confirm && <ConfirmDialog title={t(`confirm.${confirm.kind}.title`)} warning={t(`confirm.${confirm.kind}.warning`, { key: confirm.key })} confirmLabel={t(confirm.kind === 'nic' ? 'hardware.remove' : `hardware.${confirm.kind}`)} busy={busy} onConfirm={() => void doConfirm()} onCancel={() => setConfirm(null)} />}
    </>
  );
}
