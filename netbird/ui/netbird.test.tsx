import { describe, expect, it, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import fr from '../locales/fr.json';
import en from '../locales/en.json';
import Workspace from './Workspace';

const apiFetch = vi.fn();
let admin = true;

vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
  useModuleEvents: () => undefined,
  useAuthRole: (roles: string[]) => admin || roles.includes('operator'),
  InstancePicker: () => null,
  useInstances: () => ({ data: [{ id: 'a', name: 'NB', enabled: true, status: 'ok', config: {} }] }),
}));

beforeAll(async () => {
  await import('@ologicos/sdk');
  const i18n = getI18n();
  i18n.addResourceBundle('fr', 'mod:netbird', fr, true, true);
  i18n.addResourceBundle('en', 'mod:netbird', en, true, true);
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  admin = true;
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, opts?: { method?: string }) => {
    if (url.endsWith('/latest')) return { snapshot: { ts: '2026-01-01T00:00:00Z', status: 'ok', openPolicy: true, counts: { peers: 2, online: 1, gateways: 0, gatewaysOffline: 0, pending: 0 } } };
    if (url.endsWith('/r/peers')) return { items: [{ id: 'p1', name: 'laptop', ip: '100.64.0.2', connected: true, groups: [] }] };
    if (url.endsWith('/r/setup-keys') && opts?.method === 'POST') return { id: 'k1', key: 'ONE-TIME-KEY' };
    if (url.endsWith('/enroll')) return { method: 'manual', commands: { linux: 'netbird up' } };
    return { items: [] };
  });
});

describe('netbird', () => {
  it('affiche les pairs et la politique ouverte', async () => {
    render(<Workspace />);
    expect(await screen.findByText('laptop')).toBeTruthy();
    expect(await screen.findByText(/1\/2 pairs en ligne/)).toBeTruthy();
    expect(screen.getByText(/All ↔ All/)).toBeTruthy();
  });

  it('cache les onglets d\'administration à un opérateur', async () => {
    admin = false;
    render(<Workspace />);
    expect(screen.queryByRole('tab', { name: 'Serveur' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Enrôler' })).toBeTruthy();
  });

  it('crée une clé et l\'affiche une seule fois', async () => {
    render(<Workspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Accès' }));
    const section = await screen.findByRole('region', { name: 'Clés de configuration' });
    fireEvent.click(section.querySelector('button')!);
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'srv' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('ONE-TIME-KEY')).toBeTruthy();
    const post = apiFetch.mock.calls.find(([u, o]) => String(u).endsWith('/r/setup-keys') && o?.method === 'POST');
    expect(post?.[1].json).toMatchObject({ name: 'srv', type: 'one-off', expires_in: 604800, usage_limit: 0 });
  });

  it('génère une commande d\'enrôlement', async () => {
    admin = false;
    render(<Workspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Enrôler' }));
    fireEvent.change(screen.getByLabelText('Méthode'), { target: { value: 'manual' } });
    fireEvent.click(screen.getByRole('button', { name: 'Générer les commandes' }));
    await waitFor(() => expect(screen.getByText('netbird up')).toBeTruthy());
  });
});
