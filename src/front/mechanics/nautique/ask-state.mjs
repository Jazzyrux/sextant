/**
 * Calcul pur de l'état du parcours nautique : la question tapée, l'indice, la
 * réponse, l'erreur et l'attente. Le hook `use-ask.ts` ne fait plus que
 * déclencher ces transitions ; un composant n'en contient aucune.
 */
import { HINT_IDLE, HINT_TOO_SHORT } from './ask.mjs';

export const ASK_INITIAL = Object.freeze({
  question: '',
  hint: HINT_IDLE,
  result: null,
  error: null,
  pending: false,
});

/**
 * Une transition d'état, sans effet : même état et même action, même état
 * suivant. `quiet` évite d'allumer l'attente sur un rejeu automatique.
 */
export function askReducer(state, action) {
  switch (action?.type) {
    case 'change':
      return { ...state, question: String(action.text ?? '') };
    case 'too-short':
      return { ...state, hint: HINT_TOO_SHORT };
    case 'begin':
      return { ...state, hint: HINT_IDLE, pending: action.quiet ? state.pending : true };
    case 'ok':
      return { ...state, result: action.result ?? null, error: null, pending: false };
    case 'fail':
      return { ...state, result: null, error: String(action.error ?? 'erreur inconnue'), pending: false };
    default:
      return state;
  }
}
