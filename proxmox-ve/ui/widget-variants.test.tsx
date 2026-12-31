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
  getI18n().addResourceBundle('fr', 'mod:proxmox-ve', fr, true, true);
  await getI18n().changeLanguage('fr');
});

const mount = async (variant: string, compact?: boolean) => {
  const { default: Widget } = await import('./Widget');
  return render(<Widget instanceId="a" mode="single" variant={variant} compact={compact} />);
};

describe('modèles de widget', () => {
  const guest = (name: string, cpuPct: number, memB: number, status = 'running') => ({ id: name, name, status, template: false, cpuPct, memB, memPct: 50 });
  const snap = { status: 'ok', guests: [guest('petit', 1, 900), guest('gros', 80, 100), guest('arret', 99, 999, 'stopped')], storages: [{ id: 's', name: 'local-zfs', node: null, pct: 70, usedB: 7, totalB: 10 }] };
  const names = () => screen.getAllByRole('meter').map((m) => m.getAttribute('aria-label'));
  it.each([['top-cpu', ['gros', 'petit']], ['top-ram', ['petit', 'gros']], ['storages', ['local-zfs']]])('%s', async (variant, expected) => {
    snapshot = snap;
    await mount(variant);
    await screen.findAllByRole('meter');
    expect(names()).toEqual(expected);
  });
});
