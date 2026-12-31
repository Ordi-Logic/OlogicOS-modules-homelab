import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import fr from '../locales/fr.json';

let snapshot: unknown;
vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  apiFetch: async (url: string) => (url.endsWith('/clients')
    ? { clients: [], auto: [{ name: 'laptop', ip: '192.168.1.10' }] }
    : url.includes('/history') ? { samples: [] } : url.endsWith('/latest') ? { snapshot, pendingChanges: false } : snapshot),
  useModuleEvents: () => undefined,
  useInstances: () => ({ data: [{ id: 'a', name: 'inst-a', enabled: true, status: 'ok', config: {} }] }),
}));

beforeAll(async () => {
  await import('@ologicos/sdk');
  getI18n().addResourceBundle('fr', 'mod:opnsense', fr, true, true);
  await getI18n().changeLanguage('fr');
});

const mount = async (variant: string, compact?: boolean) => {
  const { default: Widget } = await import('./Widget');
  return render(<Widget instanceId="a" mode="single" variant={variant} compact={compact} />);
};

describe('modèles de widget', () => {
  it('passerelles et interfaces', async () => {
    snapshot = {
      status: 'ok', gateways: [{ name: 'WAN_GW', health: 'ok', rttMs: 4, lossPct: 0 }],
      interfaces: [{ id: 'wan', descr: 'WAN', status: 'up', rxBps: 1000, txBps: 10 }, { id: 'opt1', descr: 'DMZ', status: 'down', rxBps: null, txBps: null }],
    };
    const a = await mount('gateways');
    expect(await screen.findByText('WAN_GW')).toBeInTheDocument();
    a.unmount();
    await mount('interfaces');
    expect(await screen.findByText('DMZ')).toBeInTheDocument();
    expect(screen.getByText('hors service')).toBeInTheDocument();
  });
});
