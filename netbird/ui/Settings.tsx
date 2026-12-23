// Formulaire d'instance : serveur existant (URL + jeton) ou serveur à déployer sur une machine déjà déclarée. Le jeton n'est
// jamais pré-rempli : un champ vide à l'édition conserve la valeur stockée.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, CredentialSourcePicker, inputClass, useInstances, useModules, useVaultBindings, type SettingsProps } from '@ologicos/sdk';
import { Fields, type Field, type Value } from './components/Fields';

type Kind = 'ssh' | 'docker';
interface Federation { ssh?: { osType?: string; osTypeKey?: string }; docker?: object }

/** Machines visibles par l'utilisateur, d'après les fédérations déclarées par les manifestes (aucun module nommé en dur). */
function useHosts() {
  const { data: modules = [] } = useModules();
  const { data: instances = [] } = useInstances();
  return instances.flatMap((i) => {
    const fed = modules.find((m) => m.id === i.moduleId)?.manifest?.federation as Federation | undefined;
    if (i.enabled === false || !fed) return [];
    const os = fed.ssh && ((fed.ssh.osTypeKey && i.config?.[fed.ssh.osTypeKey]) || fed.ssh.osType);
    const kinds: Kind[] = [...(os === 'linux' ? ['ssh' as const] : []), ...(fed.docker ? ['docker' as const] : [])];
    return kinds.map((kind) => ({ kind, id: i.id, name: i.name }));
  });
}

export default function Settings({ moduleId, instance, onClose }: SettingsProps) {
  const { t } = useTranslation('mod:netbird');
  const c = instance?.config ?? {};
  const [v, setV] = useState<Record<string, Value>>({
    instanceName: instance?.name ?? '', mode: String(c.mode ?? 'existing'), serverUrl: String(c.serverUrl ?? ''), apiToken: '',
    host: c.hostRef ? `${String(c.hostKind ?? 'ssh')}:${String(c.hostRef)}` : '', watchPeers: String(c.watchPeers ?? ''),
  });
  const [test, setTest] = useState<{ ok: boolean; peers?: number; error?: string } | 'running' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const vault = useVaultBindings(instance);
  const hosts = useHosts();
  const deploy = v.mode === 'deploy';
  const str = (k: string) => String(v[k] ?? '').trim();
  const fields: Field[] = [
    { key: 'instanceName', type: 'text', required: true },
    { key: 'mode', type: 'select', required: true, options: ['existing', 'deploy'].map((value) => ({ value, label: t(`settings.mode_${value}`) })) },
    ...(deploy
      ? [{ key: 'host', type: 'select' as const, required: true, options: hosts.map((h) => ({ value: `${h.kind}:${h.id}`, label: `${h.name} — ${t(`settings.kind_${h.kind}`)}` })) }]
      : [{ key: 'serverUrl', type: 'text' as const }, ...(vault.covers('apiToken') ? [] : [{ key: 'apiToken', type: 'password' as const, required: !instance }])]),
    { key: 'watchPeers', type: 'text' },
  ];
  const config = () => {
    const [hostKind, hostRef] = str('host').split(':');
    return {
      instanceName: str('instanceName'), mode: str('mode'), watchPeers: str('watchPeers'),
      ...(deploy ? { hostKind, hostRef } : { serverUrl: str('serverUrl'), ...(str('apiToken') ? { apiToken: str('apiToken') } : {}) }),
    };
  };

  const runTest = async () => {
    setTest('running');
    try {
      setTest(await apiFetch(`/api/modules/${moduleId}/test-connection`, {
        method: 'POST', json: { instanceId: instance?.id, ...vault.testPayload(), serverUrl: str('serverUrl'), ...(str('apiToken') ? { apiToken: str('apiToken') } : {}) },
      }));
    } catch (e) { setTest({ ok: false, error: e instanceof ApiError ? e.message : 'error' }); }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (vault.incomplete) return;
    setSaving(true); setErr(null);
    try {
      const body = { name: str('instanceName'), config: config(), ...vault.payload() };
      if (instance) await apiFetch(`/api/instances/${instance.id}`, { method: 'PATCH', json: body });
      else await apiFetch('/api/instances', { method: 'POST', json: { moduleId, ...body } });
      onClose();
    } catch (x) { setErr(x instanceof ApiError ? x.message : t('settings.saveError')); setSaving(false); }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" data-testid="nb-settings">
      {!deploy && <CredentialSourcePicker vault={vault} />}
      <Fields fields={fields} values={v} onChange={(k, value) => { setV((cur) => ({ ...cur, [k]: value })); setTest(null); }} />
      <p className="text-xs text-hud-muted">{t(deploy ? 'settings.deployHelp' : 'settings.tokenHelp')}</p>
      {!deploy && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={test === 'running'} onClick={() => void runTest()}>{test === 'running' ? t('working') : t('settings.test')}</Button>
          {test && test !== 'running' && <span role="status" className={`text-sm ${test.ok ? 'text-hud-ok' : 'text-hud-danger'}`}>
            {test.ok ? t('settings.testOk', { total: test.peers }) : t('settings.testFail', { reason: t(`errors.${test.error}`, { defaultValue: test.error }) })}
          </span>}
        </div>)}
      {err && <p role="alert" className="text-sm text-hud-danger">{err}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onClose}>{t('cancel')}</Button>
        <Button type="submit" variant="primary" disabled={vault.incomplete || saving}>{t('save')}</Button>
      </div>
    </form>
  );
}
