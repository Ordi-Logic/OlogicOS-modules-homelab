import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, inputClass, Modal, useInstances } from '@ologicos/sdk';
import { base, useAction, type Kind } from './useCerts';

const CHALLENGES = ['dns-01', 'http-01', 'dns-manual'] as const;

export default function NewCertificate({ instanceId, kind, onClose, onCreated }: { instanceId: string; kind: Kind; onClose: () => void; onCreated: () => void }) {
  const { t } = useTranslation('mod:certificates');
  const { data: domainDns = [] } = useInstances('domain-dns');
  const { data: cloudflare = [] } = useInstances('cloudflare');
  const providers = [...domainDns, ...cloudflare];
  const [names, setNames] = useState('');
  const [challenge, setChallenge] = useState<(typeof CHALLENGES)[number]>('dns-01');
  const [provider, setProvider] = useState('');
  const [keyType, setKeyType] = useState('ec');
  const [autoRenew, setAutoRenew] = useState(true);
  const { run, busy, error } = useAction();
  const acme = kind === 'letsencrypt';
  const list = names.split(/[\s,;]+/).filter(Boolean);
  const selected = provider || (providers[0] ? `${providers[0].moduleId}:${providers[0].id}` : '');
  const needsProvider = acme && challenge === 'dns-01';

  const submit = async () => {
    const [dnsModule, dnsInstanceId] = selected.split(':');
    const json = { names: list, keyType, autoRenew, ...(acme ? { challenge } : {}), ...(needsProvider ? { dnsModule, dnsInstanceId } : {}) };
    if (await run(() => apiFetch(`${base(instanceId)}/certificates`, { method: 'POST', json }), { success: true })) { onCreated(); onClose(); }
  };

  return (
    <Modal title={t('new.title')} onClose={onClose}>
      <form className="flex flex-col gap-3 text-sm" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label className="flex flex-col gap-1">{t('new.names')}
          <textarea className={inputClass} rows={3} value={names} onChange={(e) => setNames(e.target.value)} placeholder={acme ? 'example.com *.example.com' : 'nas.lan 192.168.1.10'} />
          <span className="text-xs text-hud-muted">{acme ? t('new.namesHintPublic') : t('new.namesHintLocal')}</span>
        </label>
        {acme && (
          <label className="flex flex-col gap-1">{t('new.challenge')}
            <select className={inputClass} value={challenge} onChange={(e) => setChallenge(e.target.value as typeof challenge)}>
              {CHALLENGES.map((c) => <option key={c} value={c}>{t(`challenges.${c}`)}</option>)}
            </select>
            <span className="text-xs text-hud-muted">{t(`challengeHints.${challenge}`)}</span>
          </label>)}
        {needsProvider && (providers.length === 0 ? <p className="text-hud-warn">{t('new.noProvider')}</p> : (
          <label className="flex flex-col gap-1">{t('new.provider')}
            <select className={inputClass} value={selected} onChange={(e) => setProvider(e.target.value)}>
              {providers.map((p) => <option key={`${p.moduleId}:${p.id}`} value={`${p.moduleId}:${p.id}`}>{p.name}</option>)}
            </select>
          </label>))}
        <label className="flex flex-col gap-1">{t('new.keyType')}
          <select className={inputClass} value={keyType} onChange={(e) => setKeyType(e.target.value)}>
            <option value="ec">ECDSA P-256</option>
            <option value="rsa">RSA 2048</option>
          </select>
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} />{t('new.autoRenew')}</label>
        {error && <p role="alert" className="text-hud-danger">{t(`errors.${error}`, { defaultValue: error })}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" variant="primary" disabled={busy || !list.length || (needsProvider && !selected)}>{t('new.submit')}</Button>
        </div>
      </form>
    </Modal>
  );
}
