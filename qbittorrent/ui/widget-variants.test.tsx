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
  getI18n().addResourceBundle('fr', 'mod:qbittorrent', fr, true, true);
  await getI18n().changeLanguage('fr');
});

const mount = async (variant: string, compact?: boolean) => {
  const { default: Widget } = await import('./Widget');
  return render(<Widget instanceId="a" mode="single" variant={variant} compact={compact} />);
};

describe('modèles de widget', () => {
  it('active : seuls les téléchargements, le plus rapide d\'abord', async () => {
    const tor = (name: string, state: string, dlspeed: number) => ({ hash: name, name, state, dlspeed, upspeed: 0, progress: 0.5, eta: 60 });
    snapshot = { status: 'ok', torrents: [tor('lent', 'downloading', 1), tor('rapide', 'downloading', 9), tor('partage', 'uploading', 0)] };
    await mount('active');
    await screen.findAllByRole('meter');
    expect(screen.getAllByRole('meter').map((m) => m.getAttribute('aria-label'))).toEqual(['rapide', 'lent']);
  });
});
