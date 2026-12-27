import { describe, expect, it, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import fr from '../locales/fr.json';
import en from '../locales/en.json';
import Workspace from './Workspace';

const apiFetch = vi.fn();
vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
  useModuleEvents: () => undefined,
  useAuthRole: () => true,
  InstancePicker: () => null,
  useInstances: (moduleId: string) => ({ data: moduleId === 'certificates' ? [{ id: 'a', name: 'LE', moduleId, enabled: true }] : moduleId === 'cloudflare' ? [{ id: 'cf', name: 'Mon Cloudflare', moduleId }] : [] }),
}));

const cert = { certId: 'c1', names: ['nas.example.com'], status: 'manual', busy: false, error: null, challenge: 'dns-manual', notAfter: null, autoRenew: true, vaultId: null,
  manualRecords: [{ name: '_acme-challenge.nas.example.com', value: 'abc' }] };

beforeAll(async () => {
  await import('@ologicos/sdk');
  const i18n = getI18n();
  i18n.addResourceBundle('fr', 'mod:certificates', fr, true, true);
  i18n.addResourceBundle('en', 'mod:certificates', en, true, true);
  await i18n.changeLanguage('fr');
});
beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, opts?: { method?: string }) => (url.endsWith('/certificates') && !opts?.method ? { kind: 'letsencrypt', certificates: [cert] } : { ok: true }));
});

describe('certificates', () => {
  it('FR et EN ont les mêmes clés', () => {
    const keys = (o: object, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v as object, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(fr).sort()).toEqual(keys(en).sort());
  });

  it('affiche les TXT à créer puis demande la validation', async () => {
    render(<Workspace />);
    expect(await screen.findByText(/_acme-challenge\.nas\.example\.com/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: fr.manual.validate }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/modules/certificates/instances/a/certificates/c1/validate', { method: 'POST', json: {} }));
  });

  it('demande un certificat DNS-01 avec le compte Cloudflare', async () => {
    render(<Workspace />);
    fireEvent.click(await screen.findByRole('button', { name: fr.new.title }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'example.com *.example.com' } });
    fireEvent.click(screen.getByRole('button', { name: fr.new.submit }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/modules/certificates/instances/a/certificates', { method: 'POST', json: { names: ['example.com', '*.example.com'], keyType: 'ec', autoRenew: true, challenge: 'dns-01', dnsModule: 'cloudflare', dnsInstanceId: 'cf' } }));
  });
});
