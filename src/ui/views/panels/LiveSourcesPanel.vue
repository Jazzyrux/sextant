<script setup>
/**
 * Front end for every live source and every live layer.
 *
 * Ce panneau ne contient pas de mise en page : il assemble des composants de la
 * bibliothèque, résolus par leur nom (`resoudreComposant`), et tient le peu
 * d'état qui leur est commun — l'onglet ouvert et la durée de vie de l'horloge,
 * de la sonde serveur et du sélecteur de globe.
 *
 * Chaque composant est chargé à la demande : tant que son onglet n'est pas
 * ouvert, son code n'est pas téléchargé. Les données vivent dans
 * `bibliotheque/etat/`, où chaque tranche est un magasin de module partagé.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';

import { t } from '../../../i18n/index.js';
import RailPanel from '../../rail/RailPanel.vue';
import { LIVE_LAYER_COUNT, LIVE_SOURCE_COUNT } from '../../../live/registry.mjs';
import '../../bibliotheque/styles/index.css';
import { resoudreComposant } from '../../bibliotheque/registre.js';
import { arreterHorloge, demarrerHorloge } from '../../bibliotheque/etat/horloge.js';
import { suivreServeur } from '../../bibliotheque/etat/serveur.js';
import { installerSelecteurGlobe } from '../../bibliotheque/etat/globe.js';
import {
  basculerCoucheSelectionnee,
  fiche,
  apercu,
  volerVersSelection,
} from '../../bibliotheque/etat/sources.js';
import { arreterAuto, demarrerAuto } from '../../bibliotheque/etat/plurivarie.js';

const EnTete = resoudreComposant('PanneauSourcesEnTete');
const Plurivarie = resoudreComposant('PanneauPlurivarie');
const Onglets = resoudreComposant('RangeeOnglets');
const Section = resoudreComposant('PanneauBibliotheque');
const ListeSources = resoudreComposant('ListeSourcesLive');
const FicheSource = resoudreComposant('FicheSourceLive');
const Couches = resoudreComposant('PanneauCouchesLive');
const Legende = resoudreComposant('LegendeChaleur');
const CarteGlobe = resoudreComposant('CarteGlobeLive');

const tab = ref('sources');

const onglets = computed(() => [
  {
    id: 'sources',
    libelle: 'Sources',
    compteur: LIVE_SOURCE_COUNT,
    testid: 'live-sources-tab-sources',
  },
  {
    id: 'layers',
    libelle: 'Couches',
    compteur: LIVE_LAYER_COUNT,
    testid: 'live-sources-tab-layers',
  },
]);

let arreterSuivi = null;
let arreterGlobe = null;

onMounted(() => {
  demarrerHorloge();
  demarrerAuto();
  arreterSuivi = suivreServeur();
  arreterGlobe = installerSelecteurGlobe();
});

onUnmounted(() => {
  arreterSuivi?.();
  arreterSuivi = null;
  arreterGlobe?.();
  arreterGlobe = null;
  arreterHorloge();
  arreterAuto();
});
</script>

<template>
  <RailPanel
    id="live-sources-panel"
    start-collapsed
    class="active"
    :title="t('SOURCES LIVE')"
    :hint="`${LIVE_SOURCE_COUNT} sources · ${LIVE_LAYER_COUNT} couches live`"
    scroll
  >
    <div class="live-sources bib-contrat">
      <EnTete />
      <Plurivarie />

      <Onglets
        :onglets="onglets"
        :actif="tab"
        etiquette="Sources et couches live"
        @choisir="tab = $event"
      />

      <Section
        v-if="tab === 'sources'"
        titre="Sources"
        :sous-titre="`${LIVE_SOURCE_COUNT} sources publiées · filtrez, triez puis ouvrez-en une`"
        :defilant="false"
        integre
      >
        <ListeSources />
        <FicheSource
          v-if="fiche"
          :fiche="fiche"
          :apercu="apercu"
          @voir="volerVersSelection"
          @basculer="basculerCoucheSelectionnee"
        />
      </Section>

      <Section
        v-else
        titre="Couches"
        :sous-titre="`${LIVE_LAYER_COUNT} couches live · représentation point ou densité`"
        :defilant="false"
        integre
      >
        <Couches />
      </Section>
    </div>

    <Legende />
    <CarteGlobe />
  </RailPanel>
</template>

<style scoped>
/* Le panneau ne porte que ce qui est réellement lui : sa racine. Les contrôles,
 * les cartes, la liste et la légende ont leur propre feuille, sous
 * `bibliotheque/styles/`, importée ici dans l'ordre de la cascade d'origine. */
.live-sources {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 10px;
  min-width: 0;
  /* Le corps du panneau est une colonne flex : sans cela la pile se comprimait
     à la hauteur visible, ses cartes débordaient de leur propre boîte et le
     scroller mesurait 1060px pour un contenu de 1295px. Une pile de cartes ne
     se comprime pas, elle définit la hauteur que le scroller parcourt. */
  flex: 0 0 auto;
}
</style>
