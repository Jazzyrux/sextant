/**
 * Couche état du parcours nautique : les enregistrements affichés, leur état de
 * source et le chargement de la route live. Aucun calcul, aucun rendu.
 */
import * as React from 'react';
import { EXTRACT_RECORDS, EXTRACT_STATE } from '@/data/nautique/extract';
import { fetchLiveRecords, LIVE_TIMEOUT_MS } from '@/data/nautique/live';

export function useNautiqueData() {
  const [records, setRecords] = React.useState<any[]>(EXTRACT_RECORDS);
  const [dataState, setDataState] = React.useState<any>(EXTRACT_STATE);
  const [liveError, setLiveError] = React.useState<string | null>(null);
  const [liveLoading, setLiveLoading] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LIVE_TIMEOUT_MS);
    (async () => {
      try {
        const live = await fetchLiveRecords(controller.signal);
        if (cancelled) return;
        setRecords(live.records);
        setDataState({
          mode: 'live',
          label: '/api/shipwrecks en direct',
          fetchedAt: live.fetchedAt,
        });
        setLiveError(null);
      } catch (e) {
        if (cancelled) return;
        setLiveError(
          controller.signal.aborted ? 'délai dépassé' : e instanceof Error ? e.message : 'erreur',
        );
        setDataState(EXTRACT_STATE);
        setRecords(EXTRACT_RECORDS);
      } finally {
        clearTimeout(timer);
        if (!cancelled) setLiveLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  return { records, dataState, liveError, liveLoading };
}
