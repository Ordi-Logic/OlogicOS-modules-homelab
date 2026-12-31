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
  getI18n().addResourceBundle('fr', 'mod:adguard-home', fr, true, true);
  await getI18n().changeLanguage('fr');
});

const mount = async (variant: string, compact?: boolean) => {
  const { default: Widget } = await import('./Widget');
  return render(<Widget instanceId="a" mode="single" variant={variant} compact={compact} />);
};

describe('modèles de widget', () => {
  it('classements : domaines, domaines bloqués, postes nommés ; 5 lignes en liste', async () => {
    snapshot = { status: 'ok', top: { domains: Array.from({ length: 12 }, (_, i) => ({ name: `d${i}.example`, count: 100 - i })), blocked: [{ name: 'ads.example', count: 3 }], clients: [{ name: '192.168.1.10', count: 7 }] } };
    const a = await mount('top-domains');
    expect(await screen.findByText('d9.example')).toBeInTheDocument();
    expect(screen.queryByText('d10.example')).toBeNull();
    a.unmount();
    const b = await mount('top-domains', true);
    await screen.findByText('d4.example');
    expect(screen.queryByText('d5.example')).toBeNull();
    b.unmount();
    const c = await mount('top-blocked');
    expect(await screen.findByText('ads.example')).toBeInTheDocument();
    c.unmount();
    await mount('top-clients');
    expect(await screen.findByText('laptop')).toBeInTheDocument();
  });
});
