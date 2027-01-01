import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import fr from '../locales/fr.json';
import i18n from '../../../core/frontend/src/i18n';
import Widget from './Widget';

const sdk = vi.hoisted(() => ({ apiFetch: vi.fn(), instances: [] as { id: string; name: string; enabled: boolean; status: string }[] }));
vi.mock('@ologicos/sdk', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiFetch: sdk.apiFetch,
  useModuleEvents: () => undefined,
  useAuthRole: () => true,
  useOpenWorkspace: () => vi.fn(),
  useInstances: () => ({ data: sdk.instances }),
}));
vi.mock('./MapView', () => ({ MAP_HEIGHT: 320, MapView: ({ layers }: { layers: { name: string }[] }) => <p data-testid="map">{layers.map((l) => l.name).join(',')}</p> }));

const inst = (id: string, name: string) => ({ id, name, enabled: true, status: 'ok' });

beforeEach(async () => {
  i18n.addResourceBundle('fr', 'mod:mobile-devices', fr, true, true);
  await i18n.changeLanguage('fr');
  sdk.apiFetch.mockReset();
  sdk.instances = [inst('a', 'Alpha'), inst('b', 'Beta')];
});

describe('widget carte', () => {
  it('réunit les appareils gérés qui partagent leur position et compte les autres', async () => {
    sdk.instances = [inst('a', 'Alpha'), inst('b', 'Beta'), inst('c', 'Gamma')];
    sdk.apiFetch.mockImplementation(async (url: string) => {
      const id = /instances\/(\w+)/.exec(url)?.[1];
      if (url.endsWith('/state')) return { paired: true, canManage: id !== 'c', online: true, lastSeenAt: '2026-01-01T12:00:00Z' };
      if (url.includes('/location?')) return { shared: id === 'a', wifi: null, track: [], position: { lat: 45, lon: -73, accuracy: 10, at: '2026-01-01T12:00:00Z' } };
      if (url.endsWith('/zones')) return { zones: [] };
      return { attribution: 'OSM' };
    });
    render(<Widget mode="aggregate" instanceIds={['a', 'b', 'c']} variant="map" />);
    expect(await screen.findByText('2 appareils sans position partagée')).toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveTextContent(/^Alpha$/);
    expect(sdk.apiFetch).not.toHaveBeenCalledWith(expect.stringContaining('/instances/c/location'));
  });
});
