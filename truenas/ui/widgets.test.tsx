import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import fr from '../locales/fr.json';
import i18n from '../../../core/frontend/src/i18n';
import Widget from './Widget';
import { fullAt } from './forecast';

const sdk = vi.hoisted(() => ({ apiFetch: vi.fn(), instances: [] as { id: string; name: string; enabled: boolean; status: string }[] }));
vi.mock('@ologicos/sdk', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiFetch: sdk.apiFetch,
  useModuleEvents: () => undefined,
  useAuthRole: () => true,
  useOpenWorkspace: () => vi.fn(),
  useInstances: () => ({ data: sdk.instances }),
}));
vi.mock('./useTruenas', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  useSnapshot: () => ({ snapshot: { pools: [{ name: 'tank', pct: 60 }] }, status: 'ok' }),
}));

const inst = (id: string, name: string) => ({ id, name, enabled: true, status: 'ok' });

beforeEach(async () => {
  i18n.addResourceBundle('fr', 'mod:truenas', fr, true, true);
  await i18n.changeLanguage('fr');
  sdk.apiFetch.mockReset();
  sdk.instances = [inst('a', 'Alpha'), inst('b', 'Beta')];
});

const points = (pcts: number[], stepDays: number) => pcts.map((pct, i) => ({ ts: new Date(Date.UTC(2026, 0, 1 + i * stepDays)).toISOString(), pct }));

describe('widget tendance des pools', () => {
  it('estime la saturation seulement avec 7 jours de données en hausse', () => {
    expect(fullAt(points([50, 60], 10))?.toISOString().slice(0, 10)).toBe('2026-02-20');
    expect(fullAt(points([50, 60], 3))).toBeNull();
    expect(fullAt(points([60, 60], 10))).toBeNull();
    expect(fullAt(points([60, 50], 10))).toBeNull();
    expect(fullAt([])).toBeNull();
  });

  it('affiche la date estimée de chaque pool', async () => {
    sdk.apiFetch.mockResolvedValue({ points: points([50, 60], 10) });
    render(<Widget mode="single" instanceId="a" variant="trend" />);
    expect(await screen.findByText(/Plein vers le 20\/02\/2026/)).toBeInTheDocument();
    expect(sdk.apiFetch).toHaveBeenCalledWith('/api/modules/truenas/instances/a/pool-history?pool=tank&days=30');
  });
});
