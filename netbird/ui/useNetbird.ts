import { useCallback, useEffect, useState } from 'react';
import type { TFunction } from 'i18next';
import { apiFetch, useModuleSnapshot, ApiError, type InstanceStatus, useAction as useSdkAction } from '@ologicos/sdk';

export const MODULE = 'netbird';
export const base = (id: string) => `/api/modules/${MODULE}/instances/${id}`;

export interface Peer { id: string; name: string; ip: string | null; connected: boolean; lastSeen: string | null; os: string | null; version: string | null; groups: { id: string; name: string }[]; approvalRequired: boolean }
export interface Snapshot {
  ts: string; status: InstanceStatus; error?: string; serverUrl?: string; peers?: Peer[]; gateways?: { id: string; name: string; connected: boolean }[]; openPolicy?: boolean;
  counts?: { peers: number; online: number; gateways: number; gatewaysOffline: number; pending: number }; unavailable?: { section: string; code: string }[];
}

export const errText = (t: TFunction, code: string | null | undefined) => (code ? t(`errors.${code}`, { defaultValue: code }) : '');
const codeOf = (e: unknown) => (e instanceof ApiError || (e instanceof Error && e.message === 'invalid_json') ? e.message : 'error');

export function useSnapshot(instanceId: string) {
  const fetch = useCallback(async (signal: AbortSignal) => {
    const l = await apiFetch<{ snapshot: Snapshot | null }>(`${base(instanceId!)}/latest`, { signal });
    return { snapshot: l.snapshot };
  }, [instanceId]);
  const { data, reload } = useModuleSnapshot({ moduleId: MODULE, instanceId, fetch });
  const refresh = useCallback(async () => {
    if (!instanceId) return;
    await apiFetch(`${base(instanceId)}/refresh`, { method: 'POST', json: {} }).catch(() => undefined);
    await reload();
  }, [instanceId, reload]);
  const snapshot = data?.snapshot ?? null;
  return { snapshot, refresh, status: (snapshot?.status ?? 'unknown') as InstanceStatus };
}

/** Charge une ressource GET ; `data` vaut `null` pendant le chargement. `url` nulle = rien à charger. */
export function useResource<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => { setData(null); }, [url]);
  useEffect(() => {
    let alive = true;
    setError(null);
    if (url) apiFetch<T>(url).then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) setError(codeOf(e)); });
    return () => { alive = false; };
  }, [url, nonce]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, reload };
}

/** Exécute une action serveur ; expose l'état occupé et le code d'erreur (jamais de message brut). */
export function useAction() {
  return useSdkAction({ codeOf });
}
