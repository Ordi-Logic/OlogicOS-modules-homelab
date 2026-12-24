import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, inputClass } from '@ologicos/sdk';
import { base, errText, post, useAction, useCreateOptions, useTask, type View } from '../useProxmox';
import Field from './Field';

export type CreateKind = 'lxc' | 'qemu' | 'clone';
const OS_TYPES = ['l26', 'l24', 'win11', 'win10', 'win8', 'win7', 'solaris', 'other'];
const INITIAL = {
  vmid: '', name: '', storage: '', diskGiB: '16', cores: '2', memory: '2048', swap: '512', bridge: '', vlan: '', firewall: false,
  template: '', ip: 'dhcp', address: '', gw: '', password: '', sshKeys: '', unprivileged: true, nesting: false,
  iso: '', ostype: 'l26', bios: 'seabios', tpm: false, bus: 'scsi', nicModel: 'virtio', agent: true,
  source: '', full: true, target: '', ciuser: '', onboot: false, start: false,
};
type Form = typeof INITIAL;

/** Création d'un conteneur LXC ou d'une VM, ou clonage d'un invité / modèle. */
export default function CreateGuestDialog({ view, onClose, onDone }: { view: View; onClose: () => void; onDone: (instanceId: string) => void }) {
  const { t } = useTranslation('mod:proxmox-ve');
  const servers = [...new Map(view.nodes.map((n) => [n.instanceId, n.instanceName])).entries()];
  const [kind, setKind] = useState<CreateKind>('lxc');
  const [instanceId, setInstanceId] = useState(servers[0]?.[0] ?? '');
  const nodes = view.nodes.filter((n) => n.instanceId === instanceId && n.status === 'online').map((n) => n.name);
  const sources = view.guests.filter((g) => g.instanceId === instanceId);
  const [node, setNode] = useState('');
  const [form, setForm] = useState<Form>(INITIAL);
  const [result, setResult] = useState<{ vmid: number; upid: string | null; followUp?: boolean; node: string } | null>(null);
  const { run, busy, error } = useAction();

  const source = sources.find((g) => g.id === form.source) ?? null;
  const onNode = kind === 'clone' ? source?.node ?? '' : nodes.includes(node) ? node : nodes[0] ?? '';
  const { options, error: optionsError } = useCreateOptions(instanceId, onNode);
  const storages = (kind === 'lxc' || (kind === 'clone' && source?.type === 'lxc') ? options?.storages.rootdir : options?.storages.images) ?? [];
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  // Valeurs par défaut issues du nœud ; un choix devenu indisponible est remplacé.
  useEffect(() => {
    if (!options) return;
    const names = storages.map((s) => s.storage);
    setForm((f) => ({
      ...f,
      storage: kind === 'clone' ? (names.includes(f.storage) ? f.storage : '') : names.includes(f.storage) ? f.storage : names[0] ?? '',
      bridge: options.bridges.includes(f.bridge) ? f.bridge : options.bridges[0] ?? '',
      template: options.templates.includes(f.template) ? f.template : options.templates[0] ?? '',
      iso: options.isos.includes(f.iso) ? f.iso : '',
    }));
  }, [options, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const task = useTask(instanceId, result?.node ?? '', result?.upid ?? null, () => onDone(instanceId));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const num = (v: string) => (v === '' ? undefined : Number(v));
    const text = (v: string) => (v.trim() === '' ? undefined : v.trim());
    const network = form.ip === 'dhcp' ? { ip: 'dhcp' } : { ip: form.address.trim(), gw: text(form.gw) };
    const common = { vmid: num(form.vmid), cores: num(form.cores), memory: num(form.memory), storage: form.storage, diskGiB: num(form.diskGiB), bridge: form.bridge, vlan: num(form.vlan), firewall: form.firewall, onboot: form.onboot, start: form.start };
    let url = `${base(instanceId)}/nodes/${encodeURIComponent(onNode)}`;
    let body: Record<string, unknown>;
    if (kind === 'lxc') {
      url += '/lxc';
      body = { ...common, hostname: form.name, ostemplate: form.template, swap: num(form.swap), ...network, password: form.password || undefined, sshKeys: text(form.sshKeys), unprivileged: form.unprivileged, nesting: form.nesting };
    } else if (kind === 'qemu') {
      url += '/qemu';
      body = { ...common, name: form.name, iso: form.iso || undefined, ostype: form.ostype, bios: form.bios, tpm: form.tpm, bus: form.bus, nicModel: form.nicModel, agent: form.agent };
    } else {
      if (!source) return;
      url += `/${source.type}/${source.vmid}/clone`;
      const cloud = source.type === 'qemu' && (form.ciuser || form.password || form.sshKeys.trim() || form.address.trim())
        ? { ciuser: text(form.ciuser), cipassword: form.password || undefined, sshKeys: text(form.sshKeys), ...(form.address.trim() ? { ip: form.address.trim(), gw: text(form.gw) } : {}) } : {};
      body = { newid: num(form.vmid), name: text(form.name), full: form.full, storage: form.full ? form.storage || undefined : undefined, target: form.target || undefined, start: form.start, ...cloud };
    }
    const r = await run(() => post<{ vmid: number; upid: string | null; followUp?: boolean }>(url, body));
    if (r) { setForm((f) => ({ ...f, password: '' })); setResult({ ...r, node: onNode }); if (!r.upid) onDone(instanceId); }
  };

  const input = (key: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label}><input className={inputClass} value={String(form[key])} onChange={(e) => set(key, e.target.value as never)} {...props} /></Field>);
  const select = (key: keyof Form, label: string, choices: [string, string][]) => (
    <Field label={label}><select className={inputClass} value={String(form[key])} onChange={(e) => set(key, e.target.value as never)}>{choices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>);
  const check = (key: keyof Form, label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(form[key])} onChange={(e) => set(key, e.target.checked as never)} />{label}</label>);
  const same = (list: string[]): [string, string][] => list.map((v) => [v, v]);
  const sshKeys = <Field label={t('create.sshKeys')} className="col-span-2"><textarea className={inputClass} rows={2} value={form.sshKeys} onChange={(e) => set('sshKeys', e.target.value)} /></Field>;

  const ready = !!onNode && !busy && (kind === 'clone' ? !!source : !!form.name && !!form.storage && !!form.bridge)
    && (kind !== 'lxc' || (!!form.template && (form.password.length >= 5 || !!form.sshKeys.trim()) && (form.ip === 'dhcp' || !!form.address.trim())));

  return (
    <div role="dialog" aria-modal="true" aria-label={t('create.title')} className="fixed inset-0 z-50 flex items-center justify-center bg-hud-bg/70 p-4">
      <div className="flex max-h-full w-full max-w-2xl flex-col gap-3 overflow-auto rounded-md border border-hud-border bg-hud-surface-strong p-4 shadow-hud-glow" data-testid="proxmox-create">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-hud-primary">{t('create.title')}</h3>
          <Button onClick={onClose}>{t('close')}</Button>
        </div>
        {(error || optionsError) && <p role="alert" className="text-sm text-hud-danger">{t('actionError', { code: errText(t, error ?? optionsError) })}</p>}

        {result ? (
          <div role="status" className="flex flex-col gap-2 text-sm">
            <p>{t('create.launched', { vmid: result.vmid })}</p>
            {result.upid && <p className={task.state === 'ok' ? 'text-hud-ok' : task.state === 'error' ? 'text-hud-danger' : 'text-hud-warn'}>{t(`create.task.${task.state}`)}{task.state === 'error' && task.exit ? ` — ${task.exit}` : ''}</p>}
            {result.followUp && <p className="text-hud-muted">{t('create.followUp')}</p>}
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
            <div role="radiogroup" aria-label={t('create.kind')} className="flex gap-1">
              {(['lxc', 'qemu', 'clone'] as const).map((k) => <Button key={k} type="button" role="radio" aria-checked={kind === k} variant={kind === k ? 'primary' : undefined} onClick={() => { setKind(k); setForm(INITIAL); }}>{t(`create.kinds.${k}`)}</Button>)}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {servers.length > 1 && <Field label={t('create.server')}><select className={inputClass} value={instanceId} onChange={(e) => { setInstanceId(e.target.value); setForm(INITIAL); }}>{servers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>}
              {kind === 'clone'
                ? select('source', t('create.source'), [['', t('create.choose')], ...sources.map((g): [string, string] => [g.id, `${g.vmid} · ${g.name}${g.template ? ` (${t('create.template')})` : ''}`])])
                : <Field label={t('guest.node')}><select className={inputClass} value={onNode} onChange={(e) => setNode(e.target.value)}>{nodes.map((n) => <option key={n}>{n}</option>)}</select></Field>}
              {input('vmid', t('create.vmid'), { type: 'number', min: 100, placeholder: options?.nextid ? String(options.nextid) : '' })}
              {input('name', t(kind === 'lxc' ? 'create.hostname' : 'guest.name'), { maxLength: 63, required: kind !== 'clone' })}

              {kind === 'lxc' && select('template', t('create.ostemplate'), same(options?.templates ?? []))}
              {kind === 'qemu' && <>
                {select('iso', t('create.iso'), [['', t('create.noIso')], ...same(options?.isos ?? [])])}
                {select('ostype', t('create.ostype'), OS_TYPES.map((v): [string, string] => [v, t(`create.ostypes.${v}`)]))}
              </>}
              {kind !== 'clone' && <>
                {select('storage', t('create.storage'), same(storages.map((s) => s.storage)))}
                {input('diskGiB', t('create.diskGiB'), { type: 'number', min: 1, required: true })}
                {input('cores', t('drawer.cores'), { type: 'number', min: 1, required: true })}
                {input('memory', t('drawer.memory'), { type: 'number', min: 16, required: true })}
                {select('bridge', t('create.bridge'), same(options?.bridges ?? []))}
                {input('vlan', t('create.vlan'), { type: 'number', min: 1, max: 4094 })}
              </>}

              {kind === 'lxc' && <>
                {input('swap', t('drawer.swap'), { type: 'number', min: 0 })}
                {select('ip', t('create.ip'), [['dhcp', 'DHCP'], ['static', t('create.static')]])}
                {form.ip === 'static' && <>{input('address', t('create.address'), { placeholder: '192.168.1.10/24' })}{input('gw', t('create.gw'))}</>}
                {input('password', t('create.password'), { type: 'password', autoComplete: 'new-password', minLength: 5 })}
                {sshKeys}
              </>}

              {kind === 'qemu' && <>
                {select('bus', t('create.bus'), same(['scsi', 'virtio', 'sata']))}
                {select('nicModel', t('create.nicModel'), same(['virtio', 'e1000', 'rtl8139', 'vmxnet3']))}
                {select('bios', t('create.bios'), [['seabios', 'SeaBIOS'], ['ovmf', 'OVMF (UEFI)']])}
              </>}

              {kind === 'clone' && source && <>
                {form.full && select('storage', t('create.storage'), [['', t('create.sameStorage')], ...same(storages.map((s) => s.storage))])}
                {nodes.length > 1 && select('target', t('create.target'), [['', source.node], ...same(nodes.filter((n) => n !== source.node))])}
                {source.type === 'qemu' && <fieldset className="col-span-2 grid grid-cols-2 gap-2 border-t border-hud-border pt-2">
                  <legend className="hud-label">{t('create.cloudInit')}</legend>
                  {input('ciuser', t('create.ciuser'))}
                  {input('password', t('create.password'), { type: 'password', autoComplete: 'new-password', minLength: 5 })}
                  {input('address', t('create.address'), { placeholder: t('create.addressHint') })}
                  {input('gw', t('create.gw'))}
                  {sshKeys}
                </fieldset>}
              </>}
            </div>
            <div className="flex flex-wrap gap-3">
              {kind === 'lxc' && <>{check('unprivileged', t('create.unprivileged'))}{check('nesting', t('create.nesting'))}</>}
              {kind === 'qemu' && <>{check('tpm', 'TPM 2.0')}{check('agent', t('create.agent'))}</>}
              {kind === 'clone' && check('full', t('create.full'))}
              {kind !== 'clone' && <>{check('firewall', t('create.firewall'))}{check('onboot', t('drawer.onboot'))}</>}
              {check('start', t('create.start'))}
            </div>
            <div className="flex justify-end"><Button type="submit" variant="primary" disabled={!ready}>{t(kind === 'clone' ? 'create.clone' : 'create.submit')}</Button></div>
          </form>
        )}
      </div>
    </div>
  );
}
