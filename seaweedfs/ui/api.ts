import { apiFetch, ApiError, useLiveData } from '@ologicos/sdk';

export const base = '/api/modules/seaweedfs';
export const errCode = (e: unknown) => (e instanceof ApiError ? e.message : 'FAILED');

export interface Snapshot {
  state: 'ok' | 'degraded' | 'down' | 'unknown'; issues: string[]; usedPct: number | null;
  master: { leader: string; isLeader: boolean; peers: string[] } | null;
  topology: { version: string; max: number; free: number; nodes: { url: string; dc: string; rack: string; volumes: number; max: number }[] } | null;
  volumes: { distinct: number; replicas: number; readOnly: number; bytes: number; files: number } | null;
  filer: { up: boolean } | null; s3: { up: boolean } | null;
}
export interface Volume { id: number; node: string; collection: string; size: number; fileCount: number; replication: string; readOnly: boolean }
export interface Identity { name: string; actions: string[]; keys: number }
export interface Install { installId: string; name: string; status: 'running' | 'completed' | 'failed'; step: string; percent: number; code: string | null; instanceId: string | null; log: string[] }
export interface DatabaseSource { sourceInstanceId: string; name: string; engine: 'postgres' | 'mongodb'; host: string | null; port: number | null }
export interface SshTarget { id: string; name: string; host: string }

/** GET périodique d'une route du module, en pause hors écran. `path` null = inactif. */
export function usePolled<T>(path: string | null, refreshMs = 10_000) {
  const { data, error, reload, updatedAt, stale } = useLiveData<T>(path ? (signal) => apiFetch<T>(path, { signal }) : null, { key: path ?? '', everyMs: refreshMs });
  return { data: data ?? null, error: error ? errCode(error) : null, reload, updatedAt, stale };
}

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KiB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MiB` : `${(n / 1073741824).toFixed(2)} GiB`);
