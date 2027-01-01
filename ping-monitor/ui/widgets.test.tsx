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

const inst = (id: string, name: string) => ({ id, name, enabled: true, status: 'ok' });

beforeEach(async () => {
  i18n.addResourceBundle('fr', 'mod:ping-monitor', fr, true, true);
  await i18n.changeLanguage('fr');
  sdk.apiFetch.mockReset();
  sdk.instances = [inst('a', 'Alpha'), inst('b', 'Beta')];
});

describe('widget bandes de disponibilité', () => {
  it('dessine un segment par contrôle et le taux de chaque cible', async () => {
    sdk.apiFetch.mockImplementation(async (url: string) => (url.includes('/history')
      ? { samples: [{ ts: '1', ok: true, latencyMs: 2 }, { ts: '2', ok: false, latencyMs: null }] } : { status: 'ok' }));
    render(<Widget mode="aggregate" instanceIds={['a', 'b']} variant="bands" />);
    const bands = await screen.findAllByRole('img', { name: /50 % sur les 2 derniers contrôles/ });
    expect(bands).toHaveLength(2);
    expect([...bands[0]!.children].map((s) => s.getAttribute('data-ok'))).toEqual(['true', 'false']);
  });
});
