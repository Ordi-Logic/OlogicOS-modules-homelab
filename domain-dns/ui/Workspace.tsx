import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, InstancePicker, StatusDot, useAuthRole, useInstances, useWorkspaceHandoff, type WorkspaceProps } from '@ologicos/sdk';
import { errText, MODULE, useLatest } from './useDns';
import Domains from './tabs/Domains';
import Records from './tabs/Records';
import Ddns from './tabs/Ddns';
import Log from './tabs/Log';

const TABS = ['domains', 'records', 'ddns', 'log'] as const;
type Tab = (typeof TABS)[number];

function One({ instanceId }: { instanceId: string }) {
  const { t, i18n } = useTranslation('mod:domain-dns');
  const { provider, snapshot, error, status, refresh } = useLatest(instanceId);
  const canAct = useAuthRole(['admin', 'operator']);
  const [tab, setTab] = useState<Tab>('domains');
  const [selected, setSelected] = useState<string>();
  const zone = selected ?? snapshot?.zones[0]?.name;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusDot status={status} />
        {provider && <span className="text-sm">{t(`providers.${provider.id}`)}</span>}
        <Button className="ml-auto" onClick={() => void refresh()}>{t('refresh')}</Button>
        <span className="w-full text-xs text-hud-muted">{snapshot ? t('lastCollect', { time: new Date(snapshot.ts).toLocaleString(i18n.language) }) : t('never')}</span>
        {error && <p role="alert" className="w-full text-sm text-hud-danger">{t('loadError')}</p>}
        {snapshot?.error && <p role="alert" className="w-full text-sm text-hud-danger">{errText(t, snapshot.error)}</p>}
      </div>
      <div role="tablist" aria-label={t('title')} className="flex flex-wrap items-center gap-1 border-b border-hud-border">
        {TABS.map((k) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k}
            className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-hud-accent text-hud-primary' : 'text-hud-muted hover:text-hud-text'}`} onClick={() => setTab(k)}>{t(`tabs.${k}`)}</button>))}
        {tab === 'records' && snapshot && snapshot.zones.length > 0 && (
          <select aria-label={t('records.zone')} className="hud-input ml-auto rounded border border-hud-border bg-hud-surface px-2 py-1 text-sm" value={zone} onChange={(e) => setSelected(e.target.value)}>
            {snapshot.zones.map((z) => <option key={z.name} value={z.name}>{z.name}</option>)}
          </select>)}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
        {tab === 'ddns' ? <Ddns instanceId={instanceId} canAct={canAct} />
          : tab === 'log' ? <Log instanceId={instanceId} />
          : !snapshot || !provider ? <p className="text-sm text-hud-muted">{t('loading')}</p>
          : tab === 'domains' ? <Domains domains={snapshot.domains} />
          : !zone ? <p className="text-sm text-hud-muted">{t('records.noZone')}</p>
          : <Records key={zone} instanceId={instanceId} zone={zone} provider={provider} canAct={canAct} />}
      </div>
    </div>
  );
}

export default function Workspace({ initialInstanceId }: WorkspaceProps) {
  const { t } = useTranslation('mod:domain-dns');
  const { data = [] } = useInstances(MODULE);
  const [id, setId] = useState<string | undefined>(initialInstanceId);
  useWorkspaceHandoff(MODULE, (h) => { if (h.instanceId) setId(h.instanceId); });
  const current = id ?? data[0]?.id;
  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4 text-hud-text">
      <div className="flex items-center gap-3">
        <h2 className="text-hud-primary">{t('title')}</h2>
        <div className="w-60"><InstancePicker moduleId={MODULE} value={current} onChange={setId} /></div>
      </div>
      {current ? <One key={current} instanceId={current} /> : <p className="text-sm text-hud-muted">{t('empty')}</p>}
    </div>
  );
}
