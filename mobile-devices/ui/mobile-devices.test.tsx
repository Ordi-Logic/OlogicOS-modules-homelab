import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '../locales/fr.json';
import { fit, project } from './geo';
import Workspace from './Workspace';
import i18n from '../../../core/frontend/src/i18n';

const sdk = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@ologicos/sdk', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiFetch: sdk.apiFetch,
  apiDownload: vi.fn(() => Promise.reject(new Error('no tile'))),
  useModuleEvents: vi.fn(),
  useAuthRole: () => true,
  useIsPocket: () => false,
  useOpenInstanceEditor: () => vi.fn(),
  useInstances: () => ({ data: [{ id: 'a', name: 'Pixel A', enabled: true }, { id: 'b', name: 'Pixel B', enabled: true }] }),
}));

const location = (lat: number) => ({ shared: true, wifi: null, track: [], position: { lat, lon: -73, accuracy: 10, at: '2026-01-01T12:00:00Z' } });

beforeEach(async () => {
  i18n.addResourceBundle('fr', 'mod:mobile-devices', fr, true, true);
  await i18n.changeLanguage('fr');
  sdk.apiFetch.mockReset().mockImplementation(async (url: string) => {
    const id = /instances\/(\w+)/.exec(url)?.[1];
    if (url.endsWith('/state')) return { paired: true, canManage: true, online: true, lastSeenAt: '2026-01-01T12:00:00Z', device: null, battery: null, storage: null };
    if (url.includes('/location?')) return location(id === 'a' ? 45 : 46);
    if (url.endsWith('/zones')) return { zones: [] };
    if (url.endsWith('/history')) return { samples: [] };
    if (url.endsWith('/shares')) return { shares: [], storages: [] };
    return { attribution: 'OSM' };
  });
});

describe('Téléphones', () => {
  it('ferme les sections par défaut et les ouvre au clic', async () => {
    render(<Workspace />);
    const state = await screen.findByRole('button', { name: fr.state });
    expect(screen.getAllByRole('button', { expanded: false }).length).toBeGreaterThan(3);
    expect(screen.queryByRole('button', { expanded: true })).toBeNull();
    fireEvent.click(state);
    expect(state.getAttribute('aria-expanded')).toBe('true');
  });

  it('affiche une colonne par téléphone coché et une seule carte commune', async () => {
    render(<Workspace />);
    const first = screen.getByRole('checkbox', { name: 'Pixel A' }) as HTMLInputElement;
    expect(first.disabled).toBe(true); // au moins un téléphone reste coché
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pixel B' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: fr.state })).toHaveLength(2));
    const map = await screen.findByRole('img', { name: fr.location.map, hidden: true });
    const legend = within(map.parentElement!.parentElement!);
    await waitFor(() => expect(legend.getByText('Pixel B')).toBeTruthy());
    expect(legend.getByText('Pixel A')).toBeTruthy();
    expect(screen.getAllByRole('img', { name: fr.location.map, hidden: true })).toHaveLength(1);

    fireEvent.click(first);
    await waitFor(() => expect(screen.getAllByRole('button', { name: fr.state })).toHaveLength(1));
    await waitFor(() => expect(legend.queryByText('Pixel A')).toBeNull());
  });

  it('cadre la carte sur tous les points', () => {
    const points = [{ lat: 45.5, lon: -73.6 }, { lat: 46.8, lon: -71.2 }];
    const view = fit(points, 600, 320)!;
    const [cx, cy] = project(view.center, view.zoom);
    for (const p of points) {
      const [x, y] = project(p, view.zoom);
      expect(Math.abs(x - cx)).toBeLessThanOrEqual(300);
      expect(Math.abs(y - cy)).toBeLessThanOrEqual(160);
    }
    expect(fit([points[0]!], 600, 320)!.zoom).toBe(15);
    expect(fit([], 600, 320)).toBeNull();
  });
});
