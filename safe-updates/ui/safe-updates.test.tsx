import { beforeAll, describe, expect, it, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import fr from '../locales/fr.json';
import AddTarget from './AddTarget';
import Workspace from './Workspace';

vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  useAuthRole: () => true,
  useInstances: (id: string) => ({ data: id === 'proxmox-ve' ? [{ id: 'px', name: 'Lab' }] : [{ id: 'lx', name: 'Hôte' }] }),
}));

beforeAll(async () => {
  await import('@ologicos/sdk');
  const i18n = getI18n();
  i18n.addResourceBundle('fr', 'mod:safe-updates', fr, true, true);
  await i18n.changeLanguage('fr');
});
afterEach(() => vi.unstubAllGlobals());

// Le vrai `apiFetch` est exercé : seul le réseau est simulé.
function network(answer: (url: string, method: string) => { status?: number; body: unknown }) {
  const posts: { url: string; type: string | null; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const method = init.method ?? 'GET';
    if (method === 'POST') posts.push({ url, type: new Headers(init.headers).get('content-type'), body: JSON.parse(String(init.body)) });
    const { status = 200, body } = answer(url, method);
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }));
  return posts;
}
const choose = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Mises à jour encadrées : envois JSON', () => {
  it('ajoute une machine, puis confirme un nom différent', async () => {
    let first = true;
    const posts = network((url, method) => {
      if (url.endsWith('/latest')) return { body: { snapshot: { guests: [{ vmid: 162, name: 'test-lxc', node: 'pve1', type: 'lxc' }] } } };
      if (method === 'POST' && first) { first = false; return { status: 409, body: { error: 'NAME_MISMATCH', message: 'NAME_MISMATCH', details: { guest: 'test-lxc', host: 'autre' } } }; }
      return { body: {} };
    });
    const done = vi.fn();
    render(<AddTarget onDone={done} />);
    choose('Instance Proxmox', 'px');
    await screen.findByRole('option', { name: /test-lxc/ });
    choose('VM ou conteneur', 'lxc/162');
    choose('Hôte Linux', 'lx');
    fireEvent.click(screen.getByRole('button', { name: 'Associer' }));
    fireEvent.click(await screen.findByRole('button', { name: "C'est la même machine" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(posts.map((p) => p.type)).toEqual(['application/json', 'application/json']);
    expect(posts[1].body).toEqual({ proxmoxInstanceId: 'px', linuxInstanceId: 'lx', node: 'pve1', type: 'lxc', vmid: 162, confirmMismatch: true });
  });

  it('lance une mise à jour', async () => {
    const posts = network((url, method) => {
      if (method === 'POST') return { body: {} };
      if (url.endsWith('/targets')) return { body: { targets: [{ _id: 't1', name: 'test-lxc', type: 'lxc', vmid: 162, node: 'pve1', hostName: 'test-lxc' }] } };
      return { body: { runs: [] } };
    });
    render(<Workspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mettre à jour' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Tous les paquets' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Mettre à jour' })[1]);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ url: '/api/modules/safe-updates/runs', type: 'application/json', body: { targetId: 't1', scope: 'all', reboot: false } });
  });
});
