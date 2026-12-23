import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { inputClass } from '@ologicos/sdk';
import ResourceSection from '../components/ResourceSection';
import { base, useResource } from '../useNetbird';
import { TABS, tokens, type Item, type Lists } from '../defs';

export default function Users({ instanceId, lists }: { instanceId: string; lists: Lists }) {
  const { t } = useTranslation('mod:netbird');
  const { data, reload } = useResource<{ items: Item[] }>(`${base(instanceId)}/r/users`);
  const [user, setUser] = useState('');
  return (
    <div className="flex flex-col gap-4">
      {TABS.users.map((d) => <ResourceSection key={d.resource} instanceId={instanceId} def={d} lists={lists} canWrite />)}
      <label className="flex items-center gap-2 text-sm"><span className="hud-label">{t('tokensOf')}</span>
        <select className={inputClass} value={user} onFocus={reload} onChange={(e) => setUser(e.target.value)}>
          <option value="">—</option>
          {data?.items.map((u) => <option key={u.id} value={u.id}>{u.name || u.email || u.id}</option>)}
        </select>
      </label>
      {user && <ResourceSection key={user} instanceId={instanceId} def={tokens} lists={lists} canWrite parent={user} />}
    </div>
  );
}
