import { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@ologicos/sdk';

export const B = '/api/modules/safe-updates';
export type RunStatus = 'running' | 'success' | 'nothing' | 'aborted' | 'failed' | 'interrupted' | 'rolling_back' | 'rolled_back';
export interface Target { _id: string; name: string; type: 'qemu' | 'lxc'; vmid: number; node: string; hostName: string | null }
export interface Step { id: string; state: 'running' | 'ok' | 'skipped' | 'error'; info?: { code?: string; detail?: unknown; pending?: boolean | number } }
export interface Run {
  _id: string; targetId: string; targetName: string; scope: 'security' | 'all'; status: RunStatus; startedAt: string; by: string | null;
  snapshot: { name: string; ready: boolean } | null; error: string | null; steps: Step[];
}
export const ACTIVE: RunStatus[] = ['running', 'rolling_back'];
export const codeOf = (e: unknown) => (e instanceof ApiError ? e.message : 'error');

/** Cibles et runs ; rafraîchis toutes les 3 s tant qu'un traitement est en cours, 30 s sinon. */
export function useSafeUpdates() {
  const [targets, setTargets] = useState<Target[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState(false);
  const reload = useCallback(async () => {
    try {
      const [t, r] = await Promise.all([apiFetch<{ targets: Target[] }>(`${B}/targets`), apiFetch<{ runs: Run[] }>(`${B}/runs`)]);
      setTargets(t.targets); setRuns(r.runs); setError(false);
    } catch { setError(true); }
  }, []);
  const busy = runs.some((r) => ACTIVE.includes(r.status));
  useEffect(() => {
    void reload();
    const timer = setInterval(() => void reload(), busy ? 3000 : 30_000);
    return () => clearInterval(timer);
  }, [reload, busy]);
  return { targets, runs, error, reload };
}

export const statusTone: Record<RunStatus, string> = {
  running: 'text-hud-primary', rolling_back: 'text-hud-primary', success: 'text-hud-ok', nothing: 'text-hud-muted',
  rolled_back: 'text-hud-warn', aborted: 'text-hud-warn', interrupted: 'text-hud-warn', failed: 'text-hud-danger',
};
