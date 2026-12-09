/**
 * Couche calcul pur de la vue historique : une question d'historique et deux
 * questions de correction, passées au moteur. Aucun rendu, aucun React.
 */
import { askNautique } from './ask.mjs';

export const HISTORY_QUESTION = 'Compare la réponse d’hier et celle d’aujourd’hui pour le Batavia.';

export const CORRECTION_QUESTIONS = [
  'Quelle correction a touché le lien navire-société ?',
  'Quelle correction a touché l’affirmation sur le registre ASIC ?',
];

/**
 * Le résultat daté et les corrections de registre, dédoublonnées par
 * identifiant. Une erreur du moteur est rendue, jamais avalée.
 */
export function buildHistory(records, dataState) {
  const options = { records, dataState };
  try {
    const result = askNautique(HISTORY_QUESTION, options);
    const seen = new Set();
    const corrections = [];
    for (const question of CORRECTION_QUESTIONS) {
      let found;
      try {
        found = askNautique(question, options);
      } catch {
        found = null;
      }
      for (const correction of found?.corrections ?? []) {
        if (seen.has(correction.id)) continue;
        seen.add(correction.id);
        corrections.push(correction);
      }
    }
    return { result, corrections, error: null };
  } catch (e) {
    return { result: null, corrections: [], error: e instanceof Error ? e.message : String(e) };
  }
}
