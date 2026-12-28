import { useCallback, useEffect, useState } from 'react';
import { apiFetch, useModuleEvents } from '@ologicos/sdk';

export const API = '/api/modules/mobile-devices';
export interface Battery { level: number; charging?: boolean }
export interface Storage { freeBytes: number; totalBytes: number }
export interface Network { type: string; operator?: string; generation?: string; level?: number }
export interface Usage { since: string; mobileBytes: number; wifiBytes: number }
export interface DeviceState {
  network?: Network | null; usage?: Usage | null;
  canManage: boolean; reachable?: boolean; paired: boolean; online: boolean; pairedAt?: string; lastSeenAt: string | null;
  device: { manufacturer?: string; model?: string; androidVersion?: string; appVersion?: string } | null;
  battery: Battery | null; storage: Storage | null;
  update?: { latest: string | null; available: boolean; supported: boolean };
}

export const usedPct = (s: Storage | null) => (s ? (1 - s.freeBytes / s.totalBytes) * 100 : null);
export const gib = (bytes: number) => Math.round((bytes / 1024 ** 3) * 10) / 10;

/** Dernier état d'un téléphone, rafraîchi à chaque envoi reçu par le serveur. */
export function useDevice(instanceId: string | undefined) {
  const [state, setState] = useState<DeviceState | null>(null);
  const [error, setError] = useState(false);
  const refresh = useCallback(async () => {
    if (!instanceId) return;
    try { setState(await apiFetch<DeviceState>(`${API}/instances/${instanceId}/state`)); setError(false); } catch { setError(true); }
  }, [instanceId]);
  useEffect(() => { setState(null); void refresh(); }, [refresh]);
  useModuleEvents('mobile-devices', instanceId, () => { void refresh(); });
  return { state, error, refresh };
}
