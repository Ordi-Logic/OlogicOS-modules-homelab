import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import fr from '../locales/fr.json';
import en from '../locales/en.json';
import CreateGuestDialog from './components/CreateGuestDialog';
import GuestDrawer from './components/GuestDrawer';
import type { View } from './useProxmox';

const apiFetch = vi.fn();
vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
  useAuthRole: () => true,
}));

beforeAll(async () => {
  await import('@ologicos/sdk');
  const i18n = getI18n();
  i18n.addResourceBundle('fr', 'mod:proxmox-ve', fr, true, true);
  i18n.addResourceBundle('en', 'mod:proxmox-ve', en, true, true);
  await i18n.changeLanguage('fr');
});

const options = { nextid: 105, storages: { images: [{ storage: 'zfs', availB: 1 }], rootdir: [{ storage: 'zfs', availB: 1 }] }, bridges: ['vmbr0'], isos: ['local:iso/debian.iso'], templates: ['local:vztmpl/debian-12.tar.zst'] };
const config = {
  name: 'web', cores: 2, sockets: 1, memory: 1024, onboot: false, tags: [], description: '', cloudInit: true, pending: ['cores'],
  disks: [{ key: 'scsi0', volume: 'zfs:vm-100-disk-0', size: '32G', mountPath: null, boot: true }], unused: [{ key: 'unused0', volume: 'zfs:vm-100-disk-1' }],
  nics: [{ key: 'net0', model: 'virtio', mac: 'AA:BB', name: null, bridge: 'vmbr0', vlan: null, firewall: false, ip: null, gw: null }], cdrom: null,
};
const view = { nodes: [{ name: 'pve1', status: 'online', instanceId: 'a', instanceName: 'Lab' }], guests: [] } as unknown as View;

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (url.endsWith('/create-options')) return options;
    if (init?.method === 'POST') return { vmid: 105, upid: null };
    if (url.endsWith('/config')) return config;
    if (url.endsWith('/snapshots')) return { snapshots: [] };
    return { storages: [] };
  });
});

describe('Proxmox : création et matériel', () => {
  it('crée un conteneur avec les valeurs proposées par le nœud', async () => {
    render(<CreateGuestDialog view={view} onClose={() => undefined} onDone={() => undefined} />);
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'vmbr0' })).toBeTruthy());
    const submit = within(dialog).getByRole('button', { name: 'Créer' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Nom d\'hôte'), { target: { value: 'ct1' } });
    fireEvent.change(within(dialog).getByLabelText(/^Mot de passe/), { target: { value: 'S3cret-pass' } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('#105'));
    const [url, init] = apiFetch.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(url).toBe('/api/modules/proxmox-ve/instances/a/nodes/pve1/lxc');
    expect(init.json).toMatchObject({ hostname: 'ct1', storage: 'zfs', bridge: 'vmbr0', ostemplate: 'local:vztmpl/debian-12.tar.zst', ip: 'dhcp', password: 'S3cret-pass' });
  });

  it('affiche disques, cartes, cloud-init et ne supprime qu\'une machine arrêtée et nommée', async () => {
    const guest = { id: 'qemu/100', vmid: 100, name: 'web', node: 'pve1', type: 'qemu', status: 'stopped', instanceId: 'a' } as never;
    render(<GuestDrawer guest={guest} canAct onClose={() => undefined} onChanged={() => undefined} />);
    await waitFor(() => expect(screen.getByTestId('proxmox-disks').textContent).toContain('scsi0'));
    expect(screen.getByText(/Redémarrage nécessaire/)).toBeTruthy();
    const sections = screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-expanded'));
    expect(sections.length).toBeGreaterThanOrEqual(5);
    expect(sections.every((b) => b.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(within(screen.getByTestId('proxmox-disks')).queryByRole('button', { name: 'Détacher' })).toBeNull(); // disque de démarrage
    expect(screen.getByTestId('proxmox-nics').textContent).toContain('AA:BB');
    const del = screen.getByRole('button', { name: 'Supprimer la machine' }) as HTMLButtonElement;
    expect(del.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Nom de confirmation'), { target: { value: 'web' } });
    expect(del.disabled).toBe(false);
  });
});
