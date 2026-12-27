// Formulaire d'instance : champs selon le fournisseur. Les secrets ne sont jamais pré-remplis ; vide = conservé.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, inputClass, type SettingsProps, CredentialSourcePicker, useVaultBindings } from '@ologicos/sdk';
import { PROVIDERS, type ProviderId } from './useDns';

const FIELDS: Record<ProviderId, { plain: string[]; secret: string[] }> = {
  route53: { plain: ['awsAccessKeyId'], secret: ['awsSecretKey'] },
  azure: { plain: ['azureTenantId', 'azureClientId', 'azureSubscriptionId'], secret: ['azureClientSecret'] },
  google: { plain: [], secret: ['googleServiceAccount'] },
  godaddy: { plain: [], secret: ['godaddyToken'] },
  easydns: { plain: ['easydnsUser'], secret: ['easydnsToken', 'easydnsKey'] },
  dnsmadeeasy: { plain: ['dnsmeApiKey'], secret: ['dnsmeSecretKey'] },
  cloudflare: { plain: [], secret: ['cloudflareToken'] },
  dyndns: { plain: ['dyndnsUser'], secret: ['dyndnsKey'] },
  duckdns: { plain: [], secret: ['duckdnsToken'] },
};
const DYNAMIC = new Set<ProviderId>(['dyndns', 'duckdns']);
type Test = { state: 'idle' | 'running' } | { state: 'ok'; zones: number; names: string[]; unverified: boolean } | { state: 'fail'; error: string };

export default function Settings({ moduleId, instance, onClose }: SettingsProps) {
  const { t } = useTranslation('mod:domain-dns');
  const c = instance?.config ?? {};
  const [name, setName] = useState(instance?.name ?? '');
  const [provider, setProvider] = useState<ProviderId>((c.provider as ProviderId) ?? 'route53');
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(Object.values(FIELDS).flatMap((f) => f.plain).map((k) => [k, String(c[k] ?? '')])),
    watchDomains: String(c.watchDomains ?? ''), manualExpiry: String(c.manualExpiry ?? ''), expiryWarnDays: String(c.expiryWarnDays ?? 30),
    pollingIntervalSec: String(c.pollingIntervalSec ?? 300), ddnsRecords: String(c.ddnsRecords ?? ''),
  }));
  const [sandbox, setSandbox] = useState(c.easydnsSandbox === true);
  const [ddns, setDdns] = useState(c.ddnsEnabled === true);
  const [ipv6, setIpv6] = useState(c.ddnsIpv6 === true);
  const [test, setTest] = useState<Test>({ state: 'idle' });
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const vault = useVaultBindings(instance);
  // Seul l'identifiant du coffre du fournisseur choisi est proposé.
  const picker = { ...vault, slots: vault.slots.filter((s) => s.id === provider) };
  const fields = FIELDS[provider];
  const dynamic = DYNAMIC.has(provider);
  const set = (k: string, v: string) => setValues((cur) => ({ ...cur, [k]: v }));
  const val = (k: string) => (values[k] ?? '').trim();
  // Un secret stocké n'est conservable que si le fournisseur n'a pas changé.
  const kept = !!instance && c.provider === provider;
  const missing = (k: string) => !vault.covers(k) && !val(k) && !(fields.secret.includes(k) && kept);
  const range = (k: string, min: number, max: number) => { const n = Number(values[k]); return !Number.isFinite(n) || n < min || n > max; };
  const needsNames = dynamic || ddns;
  const invalid = !name.trim() || [...fields.plain, ...fields.secret].some(missing) || (needsNames && !val('ddnsRecords'))
    || range('expiryWarnDays', 1, 365) || range('pollingIntervalSec', 60, 3600);

  const credentials = () => Object.fromEntries([...fields.plain, ...fields.secret].filter((k) => val(k)).map((k) => [k, val(k)]));
  const config = () => ({
    instanceName: name.trim(), provider, ...credentials(), easydnsSandbox: provider === 'easydns' && sandbox,
    watchDomains: val('watchDomains'), manualExpiry: val('manualExpiry'), expiryWarnDays: Number(values.expiryWarnDays), pollingIntervalSec: Number(values.pollingIntervalSec),
    ddnsEnabled: needsNames && ddns, ddnsRecords: val('ddnsRecords'), ddnsIpv6: ipv6,
  });

  const runTest = async () => {
    setTest({ state: 'running' });
    try {
      const r = await apiFetch<{ ok: boolean; unverified?: boolean; zoneCount?: number; zones?: string[]; error?: string }>(`/api/modules/${moduleId}/test-connection`, {
        method: 'POST', json: { instanceId: instance?.id, ...vault.testPayload(), provider, ...credentials(), ...(provider === 'easydns' ? { easydnsSandbox: sandbox } : {}), ...(dynamic ? { ddnsRecords: val('ddnsRecords') } : {}) },
      });
      setTest(r.ok ? { state: 'ok', zones: r.zoneCount ?? 0, names: r.zones ?? [], unverified: r.unverified === true } : { state: 'fail', error: r.error ?? 'error' });
    } catch (e) { setTest({ state: 'fail', error: e instanceof ApiError ? e.message : 'error' }); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid || vault.incomplete) return;
    setSaving(true); setErr(null);
    try {
      const body = { name: name.trim(), config: config() };
      if (instance) await apiFetch(`/api/instances/${instance.id}`, { method: 'PATCH', json: { ...body, ...vault.payload() } });
      else await apiFetch('/api/instances', { method: 'POST', json: { moduleId, ...body, ...vault.payload() } });
      onClose();
    } catch (x) { setErr(x instanceof ApiError ? x.message : t('settings.saveError')); setSaving(false); }
  };

  const input = (k: string, opts: { type?: string; help?: string; placeholder?: string } = {}) => (
    <label key={k} className="flex flex-col gap-1 text-sm"><span className="hud-label">{t(`module.fields.${k}`)}</span>
      <input className={inputClass} type={opts.type ?? 'text'} autoComplete="off" value={values[k] ?? ''} placeholder={opts.placeholder} onChange={(e) => set(k, e.target.value)} />
      {opts.help && <span className="text-xs text-hud-muted">{opts.help}</span>}
    </label>
  );
  const area = (k: string, help: string, rows = 3) => (
    <label key={k} className="flex flex-col gap-1 text-sm"><span className="hud-label">{t(`module.fields.${k}`)}</span>
      <textarea className={inputClass} rows={rows} value={values[k] ?? ''} onChange={(e) => set(k, e.target.value)} />
      <span className="text-xs text-hud-muted">{help}</span>
    </label>
  );

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" data-testid="dns-settings">
      <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('module.fields.instanceName')}</span>
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('module.fields.provider')}</span>
        <select className={inputClass} value={provider} onChange={(e) => { setProvider(e.target.value as ProviderId); setTest({ state: 'idle' }); }}>
          {PROVIDERS.map((p) => <option key={p} value={p}>{t(`providers.${p}`)}</option>)}
        </select>
        <span className="text-xs text-hud-muted">{t(`settings.help.${provider}`)}</span></label>
      <CredentialSourcePicker vault={picker} />
      {fields.plain.filter((k) => !vault.covers(k)).map((k) => input(k))}
      {fields.secret.filter((k) => !vault.covers(k)).map((k) => (k === 'googleServiceAccount'
        ? area(k, kept ? t('settings.secretUnchanged') : t('settings.required'), 5)
        : input(k, { type: 'password', placeholder: kept ? t('settings.secretUnchanged') : '' })))}
      {provider === 'easydns' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sandbox} onChange={(e) => setSandbox(e.target.checked)} />{t('module.fields.easydnsSandbox')}</label>}
      <fieldset className="flex flex-col gap-2 rounded border border-hud-border p-2">
        <legend className="hud-label px-1">{t('settings.ddns')}</legend>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ddns} onChange={(e) => setDdns(e.target.checked)} />{t('module.fields.ddnsEnabled')}</label>
        {needsNames && area('ddnsRecords', t(dynamic ? 'settings.dynamicHelp' : 'settings.ddnsHelp'))}
        {ddns && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ipv6} onChange={(e) => setIpv6(e.target.checked)} />{t('module.fields.ddnsIpv6')}</label>}
      </fieldset>
      <fieldset className="flex flex-col gap-2 rounded border border-hud-border p-2">
        <legend className="hud-label px-1">{t('settings.tracking')}</legend>
        {input('watchDomains', { help: t('settings.watchHelp') })}
        {input('manualExpiry', { help: t('settings.manualHelp') })}
        {input('expiryWarnDays', { type: 'number' })}
        {input('pollingIntervalSec', { type: 'number', help: t('settings.range', { min: 60, max: 3600 }) })}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={test.state === 'running'} onClick={() => void runTest()}>{test.state === 'running' ? t('settings.testing') : t('settings.test')}</Button>
        <span role="status" className={`text-sm ${test.state === 'ok' ? 'text-hud-ok' : 'text-hud-danger'}`}>
          {test.state === 'ok' && (test.unverified ? t('settings.testUnverified') : t('settings.testOk', { count: test.zones, names: test.names.join(', ') }))}
          {test.state === 'fail' && t('settings.testFail', { reason: t(`errors.${test.error}`, { defaultValue: test.error }) })}
        </span>
      </div>
      {err && <p role="alert" className="text-sm text-hud-danger">{err}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onClose}>{t('cancel')}</Button>
        <Button type="submit" variant="primary" disabled={invalid || vault.incomplete || saving}>{t('save')}</Button>
      </div>
    </form>
  );
}
