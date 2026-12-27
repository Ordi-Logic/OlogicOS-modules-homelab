import { useCallback, useEffect, useState } from 'react';
import type { TFunction } from 'i18next';
import { apiFetch, useModuleSnapshot, type InstanceStatus } from '@ologicos/sdk';

export const MODULE = 'jellyfin';
export const base = (id: string) => `/api/modules/${MODULE}/instances/${id}`;

export type Mode = 'directplay' | 'directstream' | 'transcode-hw' | 'transcode-cpu';
export interface StreamSide { decision: string; from: string | null; to: string | null; width?: number | null; height?: number | null; channels?: number | null }
export interface Session {
  id: string | null; user: string; kind: 'movie' | 'episode' | 'track' | 'show' | 'album' | 'other'; title: string | null; subtitle: string | null; code: string | null; year: number | null;
  quality: string | null; artId: string | null; progressPct: number | null; positionMs: number | null; durationMs: number | null; state: 'playing' | 'paused';
  device: { client: string | null; name: string | null; ip: string | null; local: boolean | null };
  stream: { mode: Mode; hw: boolean; hwType: string | null; video: StreamSide; audio: StreamSide; mbps: number; fps: number | null; reasons: string[] };
}
export interface Folder { id: string | null; name: string | null; type: string; refreshing: boolean; progress: number | null }
export interface Recent { id: string; kind: string; title: string | null; subtitle: string | null; code: string | null; year: number | null; quality: string | null; addedAt: string | null; artId: string | null }
export interface Task {
  id: string; key: string | null; name: string | null; category: string | null; description: string | null; state: string; progress: number | null; important: boolean;
  last: { status: string | null; startedAt: string | null; endedAt: string | null } | null;
}
export interface Snapshot {
  ts: string; status: InstanceStatus; error?: string;
  server: { name: string | null; version: string | null; os: string | null; architecture: string | null; pendingRestart: boolean | null };
  update: { available: boolean; version: string | null } | null;
  sessions: Session[];
  counts: { total: number; directPlay: number; directStream: number; transcodeHw: number; transcodeCpu: number; transcode: number; paused: number };
  bandwidth: { totalMbps: number; localMbps: number; remoteMbps: number };
  library: { movies: number | null; series: number | null; episodes: number | null; albums: number | null; songs: number | null; artists: number | null };
  folders: Folder[]; tasks: Task[]; recent: Recent[];
  alerts: { kind: string; severity: string }[]; unavailable: { section: string; code: string }[];
}

const THROTTLE_MS = 2000;

/** Dernier snapshot, rechargé (throttle 2 s) à chaque événement `jellyfin.metrics` de l'instance. */
export function useSnapshot(instanceId: string | undefined) {
  const fetch = useCallback(async (signal: AbortSignal) => {
    const l = await apiFetch<{ snapshot: Snapshot | null }>(`${base(instanceId!)}/latest`, { signal });
    return { snapshot: l.snapshot };
  }, [instanceId]);
  const { data, error: failure, lastEventAt, reload, mutate } = useModuleSnapshot({ moduleId: MODULE, instanceId, fetch, events: 'jellyfin.metrics', throttleMs: THROTTLE_MS });
  const setSnapshot = useCallback((next: Snapshot | null) => mutate((cur) => ({ ...cur, snapshot: next })), [mutate]);
  const refresh = useCallback(async () => {
    if (!instanceId) return;
    await apiFetch(`${base(instanceId)}/refresh`, { method: 'POST', json: {} }).catch(() => undefined);
    await reload();
  }, [instanceId, reload]);
  const snapshot = data?.snapshot ?? null;
  const error = failure !== null;
  return { snapshot, setSnapshot, error, lastEventAt, reload, refresh, status: (snapshot?.status ?? 'unknown') as InstanceStatus };
}

export { useAction } from '@ologicos/sdk';

export const post = <T,>(url: string, json?: unknown) => apiFetch<T>(url, { method: 'POST', json: json ?? {} });

/** Progression « temps réel » : extrapole la position entre deux collectes pour les lectures en cours. */
export function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}
export function livePct(s: Session, snapshotTs: string, now: number): number | null {
  if (s.positionMs === null || !s.durationMs) return s.progressPct;
  const elapsed = s.state === 'playing' ? Math.max(0, now - Date.parse(snapshotTs)) : 0;
  return Math.max(0, Math.min(100, ((s.positionMs + elapsed) / s.durationMs) * 100));
}

export const mediaLabel = (s: { title: string | null; code?: string | null }) => [s.title ?? '—', s.code].filter(Boolean).join(' · ');
export const fmtMbps = (n: number | null | undefined, lang: string) => (n === null || n === undefined ? '—' : `${n.toLocaleString(lang, { maximumFractionDigits: 1 })} Mbps`);
export const modeClass: Record<Mode, string> = {
  directplay: 'border-hud-accent text-hud-accent', directstream: 'border-hud-accent text-hud-accent',
  'transcode-hw': 'border-hud-warn text-hud-warn', 'transcode-cpu': 'border-hud-danger text-hud-danger',
};
export const statusText: Record<InstanceStatus, string> = { ok: 'text-hud-ok', degraded: 'text-hud-warn', down: 'text-hud-danger', unknown: 'text-hud-muted' };
export const errText = (t: TFunction, code: string | null) => (code ? t(`errors.${code}`, { defaultValue: code }) : '');
