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
  i18n.addResourceBundle('fr', 'mod:certificates', fr, true, true);
  await i18n.changeLanguage('fr');
  sdk.apiFetch.mockReset();
  sdk.instances = [inst('a', 'Alpha'), inst('b', 'Beta')];
});

describe('widget échéancier', () => {
  it('mêle les émetteurs et trie par échéance, échecs en tête', async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000 + 3_600_000).toISOString();
    const cert = (certId: string, notAfter: string | null, status = 'valid') => ({ certId, names: [certId], status, busy: false, notAfter });
    sdk.apiFetch.mockImplementation(async (url: string) => ({ kind: 'internal-ca', certificates: url.includes('/a/') ? [cert('loin.lan', day(200))] : [cert('proche.lan', day(10)), cert('casse.lan', null, 'failed')] }));
    render(<Widget mode="aggregate" instanceIds={['a', 'b']} variant="timeline" />);
    await screen.findByText('loin.lan');
    await screen.findByText('proche.lan');
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('span span')!.textContent)).toEqual(['casse.lan', 'proche.lan', 'loin.lan']);
    expect(screen.getByText('10 jours')).toBeInTheDocument();
    expect(screen.getByText('À vérifier')).toBeInTheDocument();
  });
});
