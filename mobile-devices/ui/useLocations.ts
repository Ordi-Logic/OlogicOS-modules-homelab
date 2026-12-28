import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@ologicos/sdk';
import { API } from './useDevice';
import type { Point } from './geo';

export interface Fix extends Point { at: string; accuracy: number }
export interface Zone extends Point { id?: string; name: string; radius: number }
export interface LocationData { shared: boolean; position: Fix | null; wifi: { ssid: string | null; ip: string | null } | null; track: Fix[] }
export interface DeviceLocation { data: LocationData | null; zones: Zone[]; failed: boolean }

/**
 * Position et zones des téléphones affichés. `keys` : identifiant → dernière communication, pour les seuls
 * téléphones que l'on gère (le serveur refuse les autres). Seul un téléphone dont la clé change est rechargé.
 */
export function useLocations(keys: Record<string, string>, hours: number) {
  const [byId, setById] = useState<Record<string, DeviceLocation>>({});
  const loaded = useRef<Record<string, string>>({});
  const latest = useRef<Record<string, number>>({});
  const patch = useCallback((id: string, part: Partial<DeviceLocation>) => {
    setById((all) => ({ ...all, [id]: { ...(all[id] ?? { data: null, zones: [], failed: false }), ...part } }));
  }, []);
  const reload = useCallback(async (id: string) => {
    const base = `${API}/instances/${id}`;
    const turn = (latest.current[id] ?? 0) + 1;
    latest.current[id] = turn;
    const current = () => latest.current[id] === turn; // une réponse plus ancienne n'écrase rien
    try {
      const data = await apiFetch<LocationData>(`${base}/location?hours=${hours}`);
      if (current()) patch(id, { data, failed: false });
    } catch { if (current()) patch(id, { failed: true }); }
    try {
      const { zones } = await apiFetch<{ zones: Zone[] }>(`${base}/zones`);
      if (current()) patch(id, { zones });
    } catch { /* zones absentes */ }
  }, [hours, patch]);

  useEffect(() => {
    for (const [id, seen] of Object.entries(keys)) {
      const key = `${hours}:${seen}`;
      if (loaded.current[id] !== key) { loaded.current[id] = key; void reload(id); }
    }
  }, [keys, hours, reload]);

  const setZones = useCallback((id: string, zones: Zone[]) => patch(id, { zones }), [patch]);
  return { byId, reload, setZones };
}
