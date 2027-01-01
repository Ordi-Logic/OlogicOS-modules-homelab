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
vi.mock('./useHomeAssistant', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  useHA: () => ({ tick: 0, state: { pinned: [{ entityId: 'camera.cour' }, { entityId: 'camera.porche' }] } }),
}));

const inst = (id: string, name: string) => ({ id, name, enabled: true, status: 'ok' });

beforeEach(async () => {
  i18n.addResourceBundle('fr', 'mod:home-assistant', fr, true, true);
  await i18n.changeLanguage('fr');
  sdk.apiFetch.mockReset();
  sdk.instances = [inst('a', 'Alpha'), inst('b', 'Beta')];
});

describe('widget caméra', () => {
  const cam = (id: string) => ({ entityId: `camera.${id}`, domain: 'camera', name: id, state: 'idle', attributes: {} });
  beforeEach(() => {
    localStorage.clear();
    sdk.apiFetch.mockImplementation(async (url: string) => (url.includes('/snapshot')
      ? { dataUrl: 'data:image/png;base64,AAAA' } : { items: [cam('cave'), cam('cour'), cam('porche')], total: 3 }));
  });

  it('propose les seules caméras épinglées et mémorise le choix', async () => {
    const { unmount } = render(<Widget mode="single" instanceId="a" variant="camera" />);
    const select = await screen.findByRole('combobox', { name: 'Caméra affichée' });
    expect(screen.getAllByRole('option')).toHaveLength(2);
    fireEvent.change(select, { target: { value: 'camera.porche' } });
    await waitFor(() => expect(sdk.apiFetch).toHaveBeenCalledWith('/api/modules/home-assistant/instances/a/camera/camera.porche/snapshot'));
    unmount();
    render(<Widget mode="single" instanceId="a" variant="camera" />);
    expect(await screen.findByRole('combobox', { name: 'Caméra affichée' })).toHaveValue('camera.porche');
  });
});
