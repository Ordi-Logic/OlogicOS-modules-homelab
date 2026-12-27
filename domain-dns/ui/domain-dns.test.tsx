import { describe, expect, it, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import fr from '../locales/fr.json';
import en from '../locales/en.json';
import Workspace from './Workspace';
import Settings from './Settings';

const apiFetch = vi.fn();
vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
  useModuleEvents: () => undefined,
  useAuthRole: () => true,
  InstancePicker: () => null,
  useInstances: () => ({ data: [{ id: 'a', name: 'Main', enabled: true, status: 'ok', config: {} }] }),
}));

const provider = { id: 'godaddy', dynamic: false, write: true, types: ['A', 'TXT'], proxied: false };
const snapshot = { ts: '2026-01-01T00:00:00Z', status: 'ok', zones: [{ name: 'example.com' }], ddns: null,
  domains: [{ name: 'example.com', expires: '2027-01-01T00:00:00Z', daysLeft: 5, nameServers: ['ns1.x'], autoRenew: false, source: 'rdap' }] };

beforeAll(async () => {
  await import('@ologicos/sdk');
  const i18n = getI18n();
  i18n.addResourceBundle('fr', 'mod:domain-dns', fr, true, true);
  i18n.addResourceBundle('en', 'mod:domain-dns', en, true, true);
  await i18n.changeLanguage('fr');
});
beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, opts?: { method?: string }) => {
    if (url.endsWith('/latest')) return { provider, snapshot };
    if (url.endsWith('/records') && !opts?.method) return { records: [{ name: 'nas.example.com', type: 'A', ttl: 600, values: ['192.0.2.1'] }] };
    if (url.endsWith('/test-connection')) return { ok: true, zoneCount: 1, zones: ['example.com'] };
    return { ok: true };
  });
});

describe('domain-dns', () => {
  it('FR et EN ont les mêmes clés', () => {
    const keys = (o: object, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v as object, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(fr).sort()).toEqual(keys(en).sort());
  });

  it('affiche les domaines puis supprime un enregistrement après confirmation', async () => {
    render(<Workspace />);
    expect(await screen.findByTestId('dns-domain-row')).toHaveTextContent('example.com');
    fireEvent.click(screen.getByRole('tab', { name: fr.tabs.records }));
    await screen.findByTestId('dns-record-row');
    fireEvent.click(screen.getByRole('button', { name: fr.records.delete }));
    const buttons = screen.getAllByRole('button', { name: fr.records.delete });
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/modules/domain-dns/instances/a/zones/example.com/records?type=A&name=nas', { method: 'DELETE' }));
  });

  it('n\'envoie que les champs du fournisseur choisi', async () => {
    render(<Settings moduleId="domain-dns" onClose={() => undefined} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'duckdns' } });
    expect(screen.queryByLabelText(fr.module.fields.awsAccessKeyId)).toBeNull();
    fireEvent.change(screen.getByLabelText(fr.module.fields.duckdnsToken), { target: { value: 'tok' } });
    fireEvent.click(screen.getByRole('button', { name: fr.settings.test }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/modules/domain-dns/test-connection', { method: 'POST', json: { instanceId: undefined, provider: 'duckdns', duckdnsToken: 'tok', ddnsRecords: '' } }));
  });
});
