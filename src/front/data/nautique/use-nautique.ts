/**
 * Le cas d'usage du parcours nautique : les données, la question courante, la
 * ligne de source et le rejeu quand les données live arrivent.
 *
 * La page n'orchestre plus rien : elle reçoit des valeurs prêtes à afficher.
 */
import * as React from 'react';
import { EXTRACT_META } from './extract';
import { dataSourceLine, extractMetaLine } from '../../mechanics/nautique/describe.mjs';
import { useAsk } from '../../mechanics/nautique/use-ask';
import { useNautiqueData } from './use-data';

export function useNautique() {
  const { records, dataState, liveError, liveLoading } = useNautiqueData();
  const ask = useAsk({ records, dataState });

  // Une question déjà posée est rejouée quand les données live arrivent.
  const replayed = React.useRef(false);
  const { reask } = ask;
  React.useEffect(() => {
    if (liveLoading || replayed.current) return;
    replayed.current = true;
    reask();
  }, [liveLoading, reask]);

  const dataSource = dataSourceLine({
    mode: dataState.mode,
    fetchedAt: dataState.fetchedAt,
    count: records.length,
    license: EXTRACT_META.license,
    loading: liveLoading,
    error: liveError,
  });

  return {
    ...ask,
    records,
    dataState,
    dataSource,
    extractMeta: extractMetaLine(EXTRACT_META),
  };
}
