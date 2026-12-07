<script>
export const meta = {
  description:
    'Onglet Couches : filtres qui ne désactivent rien, fiches des couches affichées, liste des couches, compteurs du pied.',
};
</script>

<script setup>
/**
 * Les filtres sont une pure vue sur l'état des couches : ils n'appellent jamais
 * `setEnabled`, donc une couche masquée garde `enabled`, ses paramètres et son
 * instantané. Compteurs, clé de chaleur et fiches se calculent sur les lignes
 * visibles, ce qui fait qu'une réinitialisation revient aux chiffres d'avant
 * dans la même image — rien n'est rechargé.
 */
import CarteCoucheLive from './CarteCoucheLive.vue';
import RangeeCoucheLive from './RangeeCoucheLive.vue';
import {
  appliquerFiltre,
  couchesMasquees,
  fiches,
  filtreActif,
  filtreFamille,
  filtreMesure,
  filtreMode,
  formaterNombre,
  lignesFiltrees,
  optionsFamille,
  optionsMesure,
  piedCouches,
  reinitialiserFiltre,
} from '../etat/couches.js';
</script>

<template>
  <div class="bib-contrat ls-couches">
    <p class="ls-layers-intro">
      Une ligne identique pour chaque couche : la même couleur, le même glyphe,
      le même compteur. Le mode bascule la couche entre points exacts et champ
      de densité.
    </p>

    <div class="ls-layer-filters" data-testid="live-layer-filters">
      <select
        v-model="filtreMode"
        aria-label="Filtrer les couches par représentation"
        data-testid="live-layer-filter-mode"
        @change="appliquerFiltre"
      >
        <option value="">Points et chaleur</option>
        <option value="points">Points seulement</option>
        <option value="heat">Chaleur seulement</option>
      </select>
      <select
        v-model="filtreMesure"
        aria-label="Filtrer les couches par mesure de chaleur"
        data-testid="live-layer-filter-measure"
        @change="appliquerFiltre"
      >
        <option value="">Toutes les mesures</option>
        <option
          v-for="measure in optionsMesure"
          :key="measure.key"
          :value="measure.key"
        >
          {{ measure.label }}
        </option>
      </select>
      <select
        v-model="filtreFamille"
        aria-label="Filtrer les couches par domaine"
        data-testid="live-layer-filter-family"
        @change="appliquerFiltre"
      >
        <option value="">Tous les domaines</option>
        <option
          v-for="family in optionsFamille"
          :key="family.family"
          :value="family.family"
        >
          {{ family.family }} ({{ family.count }})
        </option>
      </select>
    </div>

    <div
      v-if="filtreActif"
      class="ls-filter-state"
      data-testid="live-layer-filter-status"
    >
      <span>
        Filtre actif · {{ couchesMasquees }}
        {{ couchesMasquees > 1 ? 'couches masquées' : 'couche masquée' }}
      </span>
      <button
        type="button"
        data-testid="live-layer-filter-reset"
        @click="reinitialiserFiltre"
      >
        Réinitialiser
      </button>
    </div>

    <section
      v-if="fiches.length"
      class="ls-info-cards"
      data-testid="live-layer-cards"
      aria-label="Fiches des couches affichées"
    >
      <CarteCoucheLive v-for="card in fiches" :key="card.id" :card="card" />
    </section>

    <ul class="ls-layers" data-testid="live-sources-layers">
      <RangeeCoucheLive
        v-for="row in lignesFiltrees"
        :key="row.id"
        :row="row"
      />
    </ul>

    <p class="ls-layers-foot">
      {{ piedCouches.actives }} / {{ piedCouches.total }} couches actives ·
      {{ formaterNombre(piedCouches.points) }} points sur le globe ·
      {{ piedCouches.familles }} familles
    </p>
  </div>
</template>
