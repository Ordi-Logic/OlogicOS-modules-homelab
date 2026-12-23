import { useCallback, useEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { apiFetch, ApiError, useModuleEvents, type InstanceStatus } from '@ologicos/sdk';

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
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const last = useRef(0);
  const load = useCallback(async () => {
    last.current = Date.now();
    try { setSnapshot((await apiFetch<{ snapshot: Snapshot | null }>(`${base(instanceId)}/latest`)).snapshot); } catch { /* dernier instantané conservé */ }
  }, [instanceId]);
  useEffect(() => { setSnapshot(null); void load(); }, [load]);
  useModuleEvents(MODULE, instanceId, () => { if (Date.now() - last.current >= 2000) void load(); });
  const refresh = useCallback(async () => { await apiFetch(`${base(instanceId)}/refresh`, { method: 'POST', json: {} }).catch(() => undefined); await load(); }, [instanceId, load]);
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

/** Action serveur : état occupé + code d'erreur (jamais de message brut). */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null);
    try { return await fn(); } catch (e) { setError(codeOf(e)); return undefined; } finally { setBusy(false); }
  }, []);
  return { run, busy, error, clear: () => setError(null) };
}
