import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, InstancePicker, StatusDot, useAuthRole, useInstances, useWorkspaceHandoff, type WorkspaceProps } from '@ologicos/sdk';
import ResourceSection from './components/ResourceSection';
import Networks from './tabs/Networks';
import Users from './tabs/Users';
import Enroll from './tabs/Enroll';
import Server from './tabs/Server';
import Satellites from './tabs/Satellites';
import { base, errText, MODULE, useResource, useSnapshot } from './useNetbird';
import { TABS, type Item } from './defs';

const ALL = ['peers', 'access', 'networks', 'dns', 'enroll', 'satellites', 'users', 'audit', 'server'] as const;
type Tab = (typeof ALL)[number];
const ADMIN_TABS = new Set<Tab>(['users', 'audit', 'server', 'satellites']);

function One({ instanceId }: { instanceId: string }) {
  const { t, i18n } = useTranslation('mod:netbird');
  const { snapshot, status, refresh } = useSnapshot(instanceId);
  const canAct = useAuthRole(['admin', 'operator']);
  const isAdmin = useAuthRole(['admin']);
  const [tab, setTab] = useState<Tab>('peers');
  const groups = useResource<{ items: Item[] }>(`${base(instanceId)}/r/groups`);
  const peers = useResource<{ items: Item[] }>(`${base(instanceId)}/r/peers`);
  const lists = { groups: groups.data?.items ?? [], peers: peers.data?.items ?? [] };
  const tabs = ALL.filter((k) => (isAdmin || !ADMIN_TABS.has(k)) && (canAct || k !== 'enroll'));
  const simple = (key: 'peers' | 'access' | 'dns' | 'audit') => (
    <div className="flex flex-col gap-4">{TABS[key].map((d) => <ResourceSection key={d.resource} instanceId={instanceId} def={d} lists={lists} canWrite={canAct} />)}</div>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusDot status={status} />
        {snapshot?.counts && <span className="text-sm">{t('header.peers', snapshot.counts)}</span>}
        <Button className="ml-auto" onClick={() => Promise.all([refresh(), groups.reload(), peers.reload()])}>{t('refresh')}</Button>
        <span className="w-full text-xs text-hud-muted">{snapshot ? t('lastCollect', { time: new Date(snapshot.ts).toLocaleString(i18n.language) }) : t('never')}</span>
        {snapshot?.error && <p role="alert" className="w-full text-sm text-hud-danger">{errText(t, snapshot.error)}</p>}
        {snapshot?.openPolicy && <p className="w-full text-sm text-hud-warn">{t('openPolicy')}</p>}
      </div>
      <div role="tablist" aria-label={t('title')} className="flex flex-wrap gap-1 border-b border-hud-border">
        {tabs.map((k) => (
          <button key={k} role="tab" type="button" id={`nb-tab-${k}`} aria-selected={tab === k} aria-controls="nb-panel"
            className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-hud-accent text-hud-primary' : 'text-hud-muted hover:text-hud-text'}`} onClick={() => setTab(k)}>{t(`tabs.${k}`)}</button>))}
      </div>
      <div id="nb-panel" role="tabpanel" aria-labelledby={`nb-tab-${tab}`} className="min-h-0 flex-1 overflow-auto">
        {tab === 'networks' ? <Networks instanceId={instanceId} lists={lists} canWrite={canAct} />
          : tab === 'users' ? <Users instanceId={instanceId} lists={lists} />
          : tab === 'enroll' ? <Enroll instanceId={instanceId} lists={lists} isAdmin={isAdmin} />
          : tab === 'server' ? <Server instanceId={instanceId} />
          : tab === 'satellites' ? <Satellites instanceId={instanceId} lists={lists} />
          : simple(tab)}
      </div>
    </div>
  );
}

export default function Workspace({ initialInstanceId }: WorkspaceProps) {
  const { t } = useTranslation('mod:netbird');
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
