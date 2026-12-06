<script setup>
/**
 * Front end for every live source and every live layer.
 *
 * Ce panneau ne contient plus de mise en page : il assemble des composants de
 * la bibliothèque, résolus par leur nom (`resoudreComposant`), et tient le peu
 * d'état qui leur est commun — l'onglet ouvert et la durée de vie de l'horloge,
 * de la sonde serveur et du sélecteur de globe.
 *
 * Chaque composant est chargé à la demande : tant que son onglet n'est pas
 * ouvert, son code n'est pas téléchargé. Les données vivent dans
 * `bibliotheque/etat/`, où chaque tranche est un magasin de module partagé.
 */
import { onMounted, onUnmounted, ref } from 'vue';
import RailPanel from '../../rail/RailPanel.vue';
import UiBadge from '../../kit/UiBadge.vue';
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
import { arreterAuto } from '../../bibliotheque/etat/plurivarie.js';

const EnTete = resoudreComposant('PanneauSourcesEnTete');
const Plurivarie = resoudreComposant('PanneauPlurivarie');
const ListeSources = resoudreComposant('ListeSourcesLive');
const FicheSource = resoudreComposant('FicheSourceLive');
const Couches = resoudreComposant('PanneauCouchesLive');
const Legende = resoudreComposant('LegendeChaleur');
const CarteGlobe = resoudreComposant('CarteGlobeLive');
const Catalogue = resoudreComposant('ComposantCatalogue');

const tab = ref('sources');

let arreterSuivi = null;
let arreterGlobe = null;

onMounted(() => {
  demarrerHorloge();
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
    title="SOURCES LIVE"
    :hint="`${LIVE_SOURCE_COUNT} sources · ${LIVE_LAYER_COUNT} couches live`"
    scroll
  >
    <div class="live-sources">
      <EnTete />
      <Plurivarie />

      <div class="ls-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="String(tab === 'sources')"
          :class="{ on: tab === 'sources' }"
          data-testid="live-sources-tab-sources"
          @click="tab = 'sources'"
        >
          Sources
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="String(tab === 'layers')"
          :class="{ on: tab === 'layers' }"
          data-testid="live-sources-tab-layers"
          @click="tab = 'layers'"
        >
          Couches
          <UiBadge class="ls-tab-badge" tone="accent">{{ LIVE_LAYER_COUNT }}</UiBadge>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="String(tab === 'biblio')"
          :class="{ on: tab === 'biblio' }"
          data-testid="live-sources-tab-biblio"
          @click="tab = 'biblio'"
        >
          Biblio
        </button>
      </div>

      <template v-if="tab === 'sources'">
        <ListeSources />
        <FicheSource
          v-if="fiche"
          :fiche="fiche"
          :apercu="apercu"
          @voir="volerVersSelection"
          @basculer="basculerCoucheSelectionnee"
        />
      </template>

      <template v-else-if="tab === 'layers'">
        <Couches />
      </template>

      <template v-else>
        <Catalogue />
      </template>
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
  gap: 10px;
  min-width: 0;
}
</style>
