import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError, useModuleEvents } from '@ologicos/sdk';

export const MODULE = 'certificates';
export const base = (id: string) => `/api/modules/${MODULE}/instances/${id}`;

export interface Cert {
  certId: string; names: string[]; status: 'pending' | 'issuing' | 'valid' | 'failed' | 'manual'; busy: boolean; error: string | null;
  challenge: string | null; notAfter: string | null; autoRenew: boolean; vaultId: string | null; manualRecords: { name: string; value: string }[] | null;
}
export type Kind = 'internal-ca' | 'letsencrypt' | 'selfsigned';

export const daysLeft = (iso: string | null) => (iso ? Math.floor((Date.parse(iso) - Date.now()) / 86_400_000) : null);
export const daysClass = (d: number | null) => (d === null ? 'text-hud-muted' : d <= 14 ? 'text-hud-danger' : d <= 30 ? 'text-hud-warn' : 'text-hud-ok');

/** Liste des certificats ; rechargée à chaque événement et tant qu'une émission est en cours. */
export function useCerts(instanceId: string) {
  const [data, setData] = useState<{ kind: Kind; certificates: Cert[] } | null>(null);
  const [error, setError] = useState(false);
  const alive = useRef(true);
  const reload = useCallback(async () => {
    try {
      const r = await apiFetch<{ kind: Kind; certificates: Cert[] }>(`${base(instanceId)}/certificates`);
      if (alive.current) { setData(r); setError(false); }
    } catch { if (alive.current) setError(true); }
  }, [instanceId]);
  useEffect(() => { alive.current = true; void reload(); return () => { alive.current = false; }; }, [reload]);
  useModuleEvents(MODULE, instanceId, () => { void reload(); });
  const working = data?.certificates.some((c) => c.busy) ?? false;
  useEffect(() => {
    if (!working) return undefined;
    const timer = setInterval(() => void reload(), 3000);
    return () => clearInterval(timer);
  }, [working, reload]);
  return { data, error, reload };
}

/** Action serveur : état occupé + code d'erreur (jamais de message brut). */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true); setError(null);
    try { await fn(); return true; } catch (e) { setError(e instanceof ApiError ? e.message : 'error'); return false; } finally { setBusy(false); }
  }, []);
  return { run, busy, error };
}
