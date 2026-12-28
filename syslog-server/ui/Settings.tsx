// Formulaire d'un serveur syslog : protocoles, sources autorisées, conservation. Le certificat TLS vient du Coffre-Fort.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, CredentialSourcePicker, HudPanel, inputClass, useVaultBindings, type SettingsProps } from '@ologicos/sdk';
import { base } from './api';

const PANEL = 'shrink-0 [&>div]:overflow-visible';
const PROTOCOLS = [{ id: 'udp', on: true, port: 514 }, { id: 'tcp', on: true, port: 514 }, { id: 'tls', on: false, port: 6514 }] as const;

export default function Settings({ moduleId, instance, defaults, onClose }: SettingsProps) {
  const { t } = useTranslation('mod:syslog-server');
  const c: Record<string, unknown> = instance?.config ?? defaults?.config ?? {};
  const vault = useVaultBindings(instance);
  const [name, setName] = useState(instance?.name ?? defaults?.name ?? '');
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(PROTOCOLS.map((p) => [p.id, c[`${p.id}Enabled`] === undefined ? p.on : c[`${p.id}Enabled`] === true])));
  const [ports, setPorts] = useState<Record<string, string>>(() => Object.fromEntries(PROTOCOLS.map((p) => [p.id, String(c[`${p.id}Port`] ?? p.port)])));
  const [bindAddress, setBind] = useState(String(c.bindAddress ?? ''));
  const [sources, setSources] = useState(String(c.sources ?? ''));
  const [retentionDays, setRetention] = useState(String(c.retentionDays ?? 30));
  const [maxMessages, setMax] = useState(String(c.maxMessages ?? 5_000_000));
  const [check, setCheck] = useState<{ ok: boolean; problems: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const invalid = !name.trim() || vault.incomplete;
  const describe = (e: unknown) => (e instanceof ApiError ? [e.message, ...e.details].join(' — ') : t('errors.FAILED'));

  const config = () => ({
    ...Object.fromEntries(PROTOCOLS.flatMap((p) => [[`${p.id}Enabled`, on[p.id]], [`${p.id}Port`, Number(ports[p.id]) || p.port]])),
    bindAddress: bindAddress.trim(), sources: sources.trim(), retentionDays: Number(retentionDays), maxMessages: Number(maxMessages),
  });
  const runCheck = async () => {
    setErr(null);
    try { setCheck(await apiFetch(`${base}/test-connection`, { method: 'POST', json: { instanceId: instance?.id, config: config(), ...vault.testPayload() } })); } catch (e) { setErr(describe(e)); }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    setSaving(true); setErr(null);
    try {
      const body = { name: name.trim(), config: config(), ...vault.payload() };
      if (instance) await apiFetch(`/api/instances/${instance.id}`, { method: 'PATCH', json: body });
      else await apiFetch('/api/instances', { method: 'POST', json: { moduleId, ...body } });
      onClose();
    } catch (x) { setErr(describe(x)); setSaving(false); }
  };
  const input = (key: string, value: string, set: (v: string) => void, type = 'text', placeholder = '') => (
    <label className="flex flex-col gap-1 text-sm">{t(`module.fields.${key}`)}
      <input className={inputClass} type={type} value={value} placeholder={placeholder} autoComplete="off" data-testid={`syslog-field-${key}`} onChange={(e) => { set(e.target.value); setCheck(null); }} />
    </label>
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 p-1" aria-label={t('settings.title')}>
      <label className="flex flex-col gap-1 text-sm">{t('settings.name')} *
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} data-testid="syslog-field-name" />
      </label>
      <HudPanel title={t('settings.sections.receive')} collapsible defaultOpen className={PANEL}>
        <div className="flex flex-col gap-2">
          {PROTOCOLS.map((p) => (
            <div key={p.id} className="flex flex-wrap items-end gap-3">
              <label className="flex w-48 items-center gap-2 text-sm"><input type="checkbox" checked={on[p.id]} data-testid={`syslog-field-${p.id}Enabled`} onChange={(e) => { setOn((v) => ({ ...v, [p.id]: e.target.checked })); setCheck(null); }} />{t(`module.fields.${p.id}Enabled`)}</label>
              {on[p.id] && input(`${p.id}Port`, ports[p.id] ?? '', (v) => setPorts((s) => ({ ...s, [p.id]: v })), 'number')}
            </div>
          ))}
          {on.tls && <><p className="text-xs text-hud-muted">{t('settings.tlsHint')}</p><CredentialSourcePicker vault={vault} /></>}
          {input('bindAddress', bindAddress, setBind, 'text', t('settings.bindHint'))}
        </div>
      </HudPanel>
      <HudPanel title={t('settings.sections.sources')} collapsible defaultOpen className={PANEL}>
        <label className="flex flex-col gap-1 text-sm">{t('module.fields.sources')}
          <textarea className={`${inputClass} font-mono`} rows={4} value={sources} data-testid="syslog-field-sources" onChange={(e) => { setSources(e.target.value); setCheck(null); }} />
          <span className="text-xs text-hud-muted">{t('settings.sourcesHint')}</span>
        </label>
      </HudPanel>
      <HudPanel title={t('settings.sections.retention')} collapsible defaultOpen className={PANEL}>
        <div className="flex flex-wrap gap-3">{input('retentionDays', retentionDays, setRetention, 'number')}{input('maxMessages', maxMessages, setMax, 'number')}</div>
      </HudPanel>
      {check && <p className={`text-sm ${check.ok ? 'text-hud-ok' : 'text-hud-warn'}`} role="status">{check.ok ? t('settings.checkOk') : check.problems.map((p) => t(`errors.${p}`, { defaultValue: p })).join(' · ')}</p>}
      {err && <p className="text-sm text-hud-danger" role="alert">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void runCheck()}>{t('settings.check')}</Button>
        <Button variant="primary" type="submit" disabled={invalid || saving} data-testid="syslog-save">{t('settings.save')}</Button>
        <Button onClick={onClose}>{t('settings.cancel')}</Button>
      </div>
    </form>
  );
}
