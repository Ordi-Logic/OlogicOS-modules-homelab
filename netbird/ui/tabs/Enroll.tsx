import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button } from '@ologicos/sdk';
import { Fields, type Field, type Value } from '../components/Fields';
import Secret from '../components/Secret';
import { base, errText, useAction, useResource } from '../useNetbird';
import type { Lists } from '../defs';

interface Host { kind: 'ssh' | 'docker'; ref: string; name: string; host: string | null }
interface Result { method: string; host?: string; ip?: string; connected?: boolean; commands?: Record<string, string> }

export default function Enroll({ instanceId, lists, isAdmin }: { instanceId: string; lists: Lists; isAdmin: boolean }) {
  const { t } = useTranslation('mod:netbird');
  const hosts = useResource<{ hosts: Host[] }>(isAdmin ? `${base(instanceId)}/hosts` : null);
  const action = useAction();
  const [result, setResult] = useState<Result | null>(null);
  const [v, setV] = useState<Record<string, Value>>({ method: isAdmin ? 'ssh' : 'manual', hostRef: '', hostname: '', groups: [], host: '', username: '', password: '', useSsl: true, allowInsecureCert: false });
  const method = String(v.method);
  const onHost = method === 'ssh' || method === 'docker';
  const fields: Field[] = [
    { key: 'method', type: 'select', required: true, options: (isAdmin ? ['ssh', 'docker', 'windows', 'manual'] : ['windows', 'manual']).map((value) => ({ value, label: t(`enroll.method_${value}`) })) },
    ...(onHost ? [{ key: 'hostRef', type: 'select' as const, required: true, options: (hosts.data?.hosts ?? []).filter((h) => h.kind === method).map((h) => ({ value: h.ref, label: h.host ? `${h.name} (${h.host})` : h.name })) }] : []),
    ...(method === 'windows' ? [{ key: 'host', type: 'text' as const, required: true }, { key: 'username', type: 'text' as const, required: true }, { key: 'password', type: 'password' as const, required: true }, { key: 'useSsl', type: 'bool' as const }, { key: 'allowInsecureCert', type: 'bool' as const }] : []),
    { key: 'hostname', type: 'text' },
    { key: 'groups', type: 'multi', options: lists.groups.filter((g) => g.name !== 'All').map((g) => ({ value: String(g.id), label: String(g.name) })) },
  ];
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setResult(null);
    const json = {
      method, groups: v.groups, ...(String(v.hostname).trim() ? { hostname: String(v.hostname).trim() } : {}), ...(onHost ? { hostRef: v.hostRef } : {}),
      ...(method === 'windows' ? { windows: { host: String(v.host).trim(), username: v.username, password: v.password, useSsl: v.useSsl === true, allowInsecureCert: v.allowInsecureCert === true, port: v.useSsl ? 5986 : 5985 } } : {}),
    };
    const r = await action.run(() => apiFetch<Result>(`${base(instanceId)}/enroll`, { method: 'POST', json }));
    if (r) { setResult(r); setV((c) => ({ ...c, password: '' })); }
  };
  return (
    <div className="flex max-w-xl flex-col gap-3">
      <p className="text-sm text-hud-muted">{t(`enroll.help_${method}`)}</p>
      <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
        <Fields fields={fields} values={v} onChange={(k, value) => { setV((c) => ({ ...c, [k]: value, ...(k === 'method' ? { hostRef: '' } : {}) })); if (k === 'method') setResult(null); }} />
        <Button type="submit" variant="primary" className="self-start" disabled={action.busy}>{action.busy ? t('working') : t(method === 'manual' ? 'enroll.generate' : 'enroll.run')}</Button>
      </form>
      {action.error && <p role="alert" className="text-sm text-hud-danger">{errText(t, action.error)}</p>}
      {result?.ip && <p role="status" className="text-sm text-hud-ok">{t('enroll.done', { host: result.host, ip: result.ip })}</p>}
      {result?.commands && Object.entries(result.commands).map(([k, value]) => <Secret key={k} label={t(`enroll.command_${k}`)} value={value} />)}
    </div>
  );
}
