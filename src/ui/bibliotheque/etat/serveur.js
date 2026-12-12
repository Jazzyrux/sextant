/**
 * La présence du serveur, dite une seule fois pour tout le panneau.
 *
 * Un hôte qui ne sert que le client répond 503 à chaque `/api`. Quinze couches
 * ne doivent pas le dire quinze fois : une sonde, un drapeau, une phrase. Le
 * panneau explique la situation une fois et les lignes restent propres.
 */
import { computed, ref } from 'vue';
import {
  onServerPresenceChange,
  probeServerPresence,
  resetServerPresence,
  serverAbsenceReason,
  serverIsAbsent,
} from '../../../mechanics/serverPresence.js';
import { readableFeedError } from '../../liveSourcesPanel/queryState.js';
import { translateFeedError } from '../../statusText.js';
import { t } from '../../../i18n/index.js';
import { avancer } from './horloge.js';

export const serveurAbsent = ref(serverIsAbsent());
export const serveurRaison = ref(serverAbsenceReason());
export const serveurEnCours = ref(false);

let desabonnement = null;

export const corpsServeurRequis = computed(() => {
  const base = t(
    'This page serves the client alone: live feeds, cameras and radio need the Sextant server. The catalogue stays readable; layers report no data until it answers.',
  );
  const raison = readableFeedError(serveurRaison.value, { maxLength: 220 });
  return raison ? `${base} ${raison}` : base;
});

async function sonder() {
  serveurEnCours.value = true;
  try {
    await probeServerPresence({ fetchImpl: globalThis.fetch });
    serveurAbsent.value = serverIsAbsent();
    serveurRaison.value = serverAbsenceReason();
  } finally {
    serveurEnCours.value = false;
  }
}

export function verifierServeur() {
  return sonder();
}

export async function resonderServeur() {
  resetServerPresence();
  serveurAbsent.value = false;
  await sonder();
  avancer();
}

/** Branché une fois par le panneau, débranché au démontage. */
export function suivreServeur() {
  desabonnement = onServerPresenceChange((presence) => {
    serveurAbsent.value = presence.absent;
    serveurRaison.value = presence.reason;
  });
  void sonder();
  return () => {
    desabonnement?.();
    desabonnement = null;
  };
}

/** Une erreur de flux, traduite et ramenée à une ligne. */
export function erreurLisible(texte) {
  return readableFeedError(translateFeedError(texte));
}
