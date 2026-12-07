<script>
export const meta = {
  description:
    'Une couche live : glyphe, compteur, famille, cadence, âge, mesure de chaleur, mode et interrupteur.',
};
</script>

<script setup>
/**
 * Une seule ligne pour les 42 couches : même couleur, même glyphe, même
 * compteur. Le mode bascule la couche entre points exacts et champ de densité ;
 * l'interrupteur ne fait qu'activer ou désactiver la source.
 */
import {
  basculerCouche,
  basculerModeCouche,
  definirMesureCouche,
  libelleMode,
} from '../etat/couches.js';

defineProps({
  row: { type: Object, required: true },
});
</script>

<template>
  <li
    class="ls-layer bib-contrat"
    :class="{ on: row.enabled }"
    :data-layer-id="row.id"
    :style="{ '--ls-accent': row.accent }"
  >
    <span class="ls-layer-glyph" aria-hidden="true">{{ row.glyph }}</span>
    <div class="ls-layer-body">
      <div class="ls-layer-top">
        <span class="ls-layer-name">{{ row.name }}</span>
        <span class="ls-layer-count">{{ row.countText }}</span>
      </div>
      <span class="ls-layer-meta">
        {{ row.family }} · {{ row.cadence || 'cadence inconnue' }} ·
        {{ row.enabled ? row.age : 'inactive' }}
      </span>
    </div>
    <div class="ls-layer-controls">
      <select
        v-if="row.mode === 'heat' && row.measures.length"
        class="ls-layer-measure"
        :value="row.measure"
        :aria-label="`${row.name} : mesure de la chaleur`"
        @change="definirMesureCouche(row, $event.target.value)"
      >
        <option value="">Densité</option>
        <option
          v-for="measure in row.measures"
          :key="measure.key"
          :value="measure.key"
        >
          {{ measure.label }}
        </option>
      </select>
      <button
        type="button"
        class="ls-mode-chip"
        :class="{ heat: row.mode === 'heat' }"
        :title="`Représentation : ${libelleMode(row.mode)}`"
        :aria-label="`${row.name} : ${libelleMode(row.mode)}`"
        @click="basculerModeCouche(row)"
      >
        {{ libelleMode(row.mode) }}
      </button>
      <button
        type="button"
        class="ls-switch"
        :class="{ on: row.enabled }"
        :aria-pressed="String(row.enabled)"
        :aria-label="`${row.name} : ${row.enabled ? 'activée' : 'désactivée'}`"
        @click="basculerCouche(row)"
      >
        <span></span>
      </button>
    </div>
  </li>
</template>
