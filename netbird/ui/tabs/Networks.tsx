import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { inputClass } from '@ologicos/sdk';
import ResourceSection from '../components/ResourceSection';
import { base, useResource } from '../useNetbird';
import { networks, resources, routers, type Item, type Lists } from '../defs';

export default function Networks({ instanceId, lists, canWrite }: { instanceId: string; lists: Lists; canWrite: boolean }) {
  const { t } = useTranslation('mod:netbird');
  const { data, reload } = useResource<{ items: Item[] }>(`${base(instanceId)}/r/networks`);
  const [selected, setSelected] = useState('');
  const current = data?.items.find((n) => n.id === selected)?.id ?? data?.items[0]?.id;
  return (
    <div className="flex flex-col gap-4">
      <ResourceSection instanceId={instanceId} def={networks} lists={lists} canWrite={canWrite} />
      {data && data.items.length > 0 && (
        <label className="flex items-center gap-2 text-sm"><span className="hud-label">{t('resources.networks')}</span>
          <select className={inputClass} value={current} onFocus={reload} onChange={(e) => setSelected(e.target.value)}>
            {data.items.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
        </label>)}
      {current && <>
        <ResourceSection key={`r-${current}`} instanceId={instanceId} def={resources} lists={lists} canWrite={canWrite} parent={current} />
        <ResourceSection key={`g-${current}`} instanceId={instanceId} def={routers} lists={lists} canWrite={canWrite} parent={current} />
      </>}
    </div>
  );
}
