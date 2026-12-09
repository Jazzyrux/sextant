/**
 * Le cas d'usage de la vue historique : le résultat daté et les corrections,
 * calculés une fois par jeu de données. Le rendu ne calcule rien.
 */
import * as React from 'react';
import { buildHistory } from './history.mjs';

export type HistoryView = {
  result: any;
  corrections: any[];
  error: string | null;
};

export function useHistory(records: any[], dataState: any): HistoryView {
  return React.useMemo(() => buildHistory(records, dataState), [records, dataState]);
}
