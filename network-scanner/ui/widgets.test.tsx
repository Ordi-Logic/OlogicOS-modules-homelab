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
  i18n.addResourceBundle('fr', 'mod:network-scanner', fr, true, true);
  await i18n.changeLanguage('fr');
  sdk.apiFetch.mockReset();
  sdk.instances = [inst('a', 'Alpha'), inst('b', 'Beta')];
});

describe('widget nouveautés réseau', () => {
  it('liste les changements, le plus récent d\'abord', async () => {
    sdk.apiFetch.mockResolvedValue({ changes: [
      { at: '2026-01-01T10:00:00Z', type: 'host-offline', ip: '10.0.0.2', port: null },
      { at: '2026-01-02T10:00:00Z', type: 'port-opened', ip: '10.0.0.3', port: 22 },
    ] });
    render(<Widget mode="single" instanceId="a" variant="changes" />);
    await screen.findByText('10.0.0.3:22');
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('10.0.0.3:22');
    expect(sdk.apiFetch).toHaveBeenCalledWith('/api/modules/network-scanner/instances/a/changes?limit=30');
  });

  it('signale un journal illisible', async () => {
    sdk.apiFetch.mockRejectedValue(new Error('x'));
    render(<Widget mode="single" instanceId="a" variant="changes" />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
