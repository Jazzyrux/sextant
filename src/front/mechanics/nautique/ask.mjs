/**
 * Couche calcul pur du parcours nautique : une question, des enregistrements,
 * un état de données, et la réponse du moteur. Aucun React, aucun accès réseau.
 *
 * Le moteur ne change pas : ce fichier ne réécrit aucune règle, il l'appelle.
 */
import { answerNauticalQuestion } from '../../../nautique/engine.js';
import { REGISTER_FIXTURE } from '../../../nautique/register-fixture.js';

export const MIN_QUESTION_LENGTH = 3;

export const HINT_IDLE =
  'Une seule question à la fois. Le domaine répond sur les navires des eaux australiennes et sur le registre australien.';

export const HINT_TOO_SHORT = 'Écrivez une question d’au moins 3 caractères. Rien n’est envoyé.';

export function normalizeQuestion(raw) {
  return String(raw ?? '').trim();
}

export function isTooShort(text) {
  return normalizeQuestion(text).length < MIN_QUESTION_LENGTH;
}

/** La réponse du moteur, sans état et sans effet : même entrée, même sortie. */
export function askNautique(text, { records, dataState }) {
  return answerNauticalQuestion(normalizeQuestion(text), {
    records,
    register: REGISTER_FIXTURE,
    dataState,
  });
}
