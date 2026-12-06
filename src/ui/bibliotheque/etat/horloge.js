/**
 * L'horloge partagée du panneau : un compteur qui avance toutes les 1,5 s.
 *
 * Les tranches d'état relisent le gestionnaire quand `tick` change ; c'est la
 * seule raison d'être de ce module. Il est compté : deux montages (un panneau
 * réouvert avant que l'ancien soit démonté) ne créent pas deux intervalles, et
 * le dernier démontage l'arrête.
 */
import { ref } from 'vue';

export const tick = ref(0);

const CADENCE_MS = 1500;
let minuteur = null;
let montages = 0;

export function demarrerHorloge() {
  montages += 1;
  if (minuteur) return;
  minuteur = setInterval(() => {
    tick.value += 1;
  }, CADENCE_MS);
}

export function arreterHorloge() {
  montages = Math.max(0, montages - 1);
  if (montages > 0 || !minuteur) return;
  clearInterval(minuteur);
  minuteur = null;
}

/** Faire avancer d'un cran, sans attendre le prochain intervalle. */
export function avancer() {
  tick.value += 1;
}
