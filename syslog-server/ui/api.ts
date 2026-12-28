import { apiFetch, ApiError, useLiveData, useReportStale } from '@ologicos/sdk';

export const base = '/api/modules/syslog-server';
export const RANGES = ['1h', '24h', '7d', '30d'] as const;

export interface Transport { id: 'udp' | 'tcp' | 'tls'; enabled: boolean; port: number | null; listening: boolean; code: string | null; connections: number; certNotAfter: string | null }
export interface ServerStatus {
  instanceId: string; name: string; state: 'ok' | 'degraded' | 'down' | 'unknown'; issues: string[]; retentionDays?: number | null; transports: Transport[];
  sources: { cidr: string; name: string }[]; perMinute: number; received: number; rejected: number; dropped: number; errors?: number; unparsed?: number;
}
export interface Firewall { action: string; dir: string; iface: string | null; proto: string | null; src: string; dst: string; sport: number | null; dport: number | null; rule: string | null }
export interface Message { id: string; receivedAt: string; sourceIp: string; sourceName: string | null; host: string | null; app: string | null; severity: number; message: string; transport: string; fw?: Firewall }
export interface Rejected { ip: string; count: number; last: string; transport: string }
export interface Rule { id: string; name: string; enabled: boolean; maxSeverity: number; source: string; app: string; contains: string; fwAction: '' | 'pass' | 'block'; threshold: number; windowSec: number; cooldownSec: number }

export const errCode = (e: unknown) => (e instanceof ApiError ? e.message : (e as { code?: string })?.code ?? 'FAILED');

/** GET périodique d'une route du module, en pause hors écran. `path` null = inactif ; `refreshMs` 0 = une seule lecture. */
export function usePolled<T>(path: string | null, refreshMs = 10_000) {
  const { data, error, reload, updatedAt, stale } = useLiveData<T>(path ? (signal) => apiFetch<T>(path, { signal }) : null, { key: path ?? '', everyMs: refreshMs });
  useReportStale(stale, updatedAt);
  return { data: data ?? null, error: error ? errCode(error) : null, reload };
}

export const severityTone = (s: number) => (s <= 3 ? 'text-hud-danger' : s === 4 ? 'text-hud-warn' : s >= 7 ? 'text-hud-muted' : '');
