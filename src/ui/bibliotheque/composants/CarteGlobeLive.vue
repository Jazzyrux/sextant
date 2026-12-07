<script>
export const meta = {
  description:
    'Fiche du point clique sur le globe : position a l ecran, mesures publiees, centrage et fermeture au clavier.',
};
</script>

<script setup>
/**
 * La fiche suit le point cliqué : sa position est calculée par la tranche
 * d'état (`ouvrirFichePoint`), et le focus reste piégé dedans tant qu'elle est
 * ouverte, comme un dialogue natif.
 */
import ComposantFicheLive from './ComposantFicheLive.vue';
import {
  ancrePoint,
  attacherBoutonFermer,
  attacherCarte,
  fermerFichePoint,
  fichePoint,
  piegerFocus,
  volerVersPoint,
} from '../etat/globe.js';
</script>

<template>
  <Teleport to="body">
    <section
      v-if="fichePoint"
      :ref="attacherCarte"
      class="ls-globe-card bib-contrat"
      data-testid="live-globe-card"
      role="dialog"
      :aria-label="`${fichePoint.title} — fiche de source live`"
      :style="{
        left: `${ancrePoint.x}px`,
        top: `${ancrePoint.y}px`,
        width: `${ancrePoint.width || 300}px`,
      }"
      @keydown.tab="piegerFocus"
    >
      <button
        :ref="attacherBoutonFermer"
        type="button"
        class="ls-globe-close"
        aria-label="Fermer la fiche"
        @click="fermerFichePoint"
      >
        ×
      </button>
      <ComposantFicheLive
        :titre="fichePoint.title"
        :sous-titre="fichePoint.subtitle"
        :glyphe="fichePoint.glyph"
        :accent="fichePoint.accent"
        :faits="fichePoint.facts"
        :mesures="fichePoint.measures"
      >
        <p v-if="!fichePoint.measures.length" class="ls-card-note">
          Aucune mesure publiée pour ce point.
        </p>
        <footer class="ls-card-actions">
          <button
            type="button"
            class="primary"
            :disabled="!fichePoint.coordinates"
            @click="volerVersPoint"
          >
            Centrer
          </button>
          <button type="button" @click="fermerFichePoint">Fermer</button>
        </footer>
      </ComposantFicheLive>
    </section>
  </Teleport>
</template>
