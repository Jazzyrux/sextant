/**
 * Couche accès aux données du parcours nautique : la route `/api/shipwrecks`.
 * Aucun calcul, aucun rendu. Une réponse inutilisable lève, elle ne rend pas
 * une liste vide comme si c'était une donnée.
 */
import { isRecord } from './extract';

export const LIVE_TIMEOUT_MS = 20_000;

export type LiveData = { records: any[]; fetchedAt: string | null };

export async function fetchLiveRecords(signal: AbortSignal): Promise<LiveData> {
  const response = await fetch('/api/shipwrecks', {
    signal,
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload: any = await response.json();
  const records = Array.isArray(payload?.records) ? payload.records.filter(isRecord) : [];
  if (!records.length) throw new Error('aucun enregistrement utilisable');
  return {
    records,
    fetchedAt: Number.isFinite(payload.fetchedAt) ? new Date(payload.fetchedAt).toISOString() : null,
  };
}
