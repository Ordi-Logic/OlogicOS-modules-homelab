import { useCallback, useEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { apiFetch, ApiError, useModuleEvents, type InstanceStatus } from '@ologicos/sdk';

export const MODULE = 'domain-dns';
export const base = (id: string) => `/api/modules/${MODULE}/instances/${id}`;

export const PROVIDERS = ['route53', 'azure', 'google', 'godaddy', 'easydns', 'dnsmadeeasy', 'cloudflare', 'dyndns', 'duckdns'] as const;
export type ProviderId = (typeof PROVIDERS)[number];
export interface Provider { id: ProviderId; dynamic: boolean; write: boolean; types: string[]; proxied: boolean }
export interface Domain { name: string; expires: string | null; daysLeft: number | null; nameServers: string[]; autoRenew: boolean | null; source: 'provider' | 'rdap' | 'manual' | 'unknown' }
export interface DdnsResult { name: string; type?: string; status: string; from?: string; ip?: string; code?: string }
export interface Ddns { ts: string; ip: { ipv4: string | null; ipv6: string | null }; results: DdnsResult[]; error: string | null }
export interface Rrset { name: string; type: string; ttl: number; values: string[]; proxied?: boolean; readOnly?: boolean }
export interface Snapshot { ts: string; status: InstanceStatus; error?: string; zones: { name: string }[]; domains: Domain[]; ddns: Ddns | null }
interface Latest { provider: Provider | null; snapshot: Snapshot | null }

/** Dernier instantané, rechargé (au plus toutes les 2 s) à chaque événement de l'instance. */
export function useLatest(instanceId: string) {
  const [data, setData] = useState<Latest>({ provider: null, snapshot: null });
  const [error, setError] = useState(false);
  const alive = useRef(true);
  const last = useRef(0);
  const load = useCallback(async () => {
    last.current = Date.now();
    try {
      const l = await apiFetch<Latest>(`${base(instanceId)}/latest`);
      if (alive.current) { setData(l); setError(false); }
    } catch { if (alive.current) setError(true); }
  }, [instanceId]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);
  useModuleEvents(MODULE, instanceId, () => { if (Date.now() - last.current >= 2000) void load(); });
  const refresh = useCallback(async () => {
    await apiFetch(`${base(instanceId)}/refresh`, { method: 'POST', json: {} }).catch(() => undefined);
    await load();
  }, [instanceId, load]);
  return { ...data, error, refresh, status: (data.snapshot?.status ?? 'unknown') as InstanceStatus };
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

export function useResource<T>(url: string) {
  const [data, setData] = useState<T | null | undefined>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    setData(null); setError(null);
    apiFetch<T>(url).then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) { setData(undefined); setError(e instanceof ApiError ? e.message : 'error'); } });
    return () => { alive = false; };
  }, [url, nonce]);
  return { data, error, reload: () => setNonce((n) => n + 1) };
}

export const errText = (t: TFunction, code: string | null | undefined) => (code ? t(`errors.${code}`, { defaultValue: code }) : '');
export const daysClass = (days: number | null) => (days === null ? 'text-hud-muted' : days <= 7 ? 'text-hud-danger' : days <= 30 ? 'text-hud-warn' : 'text-hud-ok');
