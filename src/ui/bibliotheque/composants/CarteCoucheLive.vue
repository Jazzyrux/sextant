<script>
export const meta = {
  description:
    'Fiche d’une couche affichée : volume, représentation, mesure, plage et histogramme lu barre par barre.',
};
</script>

<script setup>
/**
 * L'histogramme se lit barre par barre : survol, focus ou appui épingle une
 * classe et affiche ses bornes exactes et son compte, au lieu de laisser
 * deviner une distribution depuis des hauteurs.
 */
import {
  basculerModeFiche,
  binActif,
  binFocalise,
  definirMesureFiche,
  defocaliserBin,
  focaliserBin,
  libelleBin,
} from '../etat/couches.js';

defineProps({
  card: { type: Object, required: true },
});
</script>

<template>
  <article
    class="ls-info-card bib-contrat"
    :class="{ hidden: card.hidden }"
    data-testid="live-layer-card"
    :data-layer-id="card.id"
    :data-card-hidden="String(card.hidden)"
    :style="{ '--ls-accent': card.accent }"
  >
    <header class="ls-info-head">
      <span class="ls-info-glyph" aria-hidden="true">{{ card.glyph }}</span>
      <div class="ls-info-title">
        <h4>
          {{ card.name }}
          <span v-if="card.hidden" class="ls-info-hidden">masquée</span>
        </h4>
        <p>{{ card.family }}</p>
      </div>
      <span class="ls-info-volume">
        <strong>{{ card.volumeText }}</strong>
        <span>{{ card.volumeLabel }}</span>
      </span>
    </header>

    <dl class="ls-info-facts">
      <div>
        <dt>Représentation</dt>
        <dd>
          <button
            type="button"
            class="ls-info-mode"
            :class="{ heat: card.mode === 'heat' }"
            :aria-label="`${card.name} : ${card.modeLabel}`"
            @click="basculerModeFiche(card)"
          >
            {{ card.modeLabel }}
          </button>
        </dd>
      </div>
      <div>
        <dt>Mesure</dt>
        <dd>
          <select
            v-if="card.mode === 'heat' && card.measures.length"
            class="ls-info-measure"
            :value="card.measureKey"
            :aria-label="`${card.name} : mesure de la chaleur`"
            @change="definirMesureFiche(card, $event.target.value)"
          >
            <option value="">Densité</option>
            <option
              v-for="measure in card.measures"
              :key="measure.key"
              :value="measure.key"
            >
              {{ measure.label }}
            </option>
          </select>
          <span v-else class="ls-info-value">
            {{ card.measureLabel }}
            <small v-if="card.unit && card.histogram" class="ls-info-unit">{{
              card.unit
            }}</small>
          </span>
        </dd>
      </div>
      <div class="wide">
        <dt>Plage</dt>
        <dd class="ls-info-range">{{ card.rangeText }}</dd>
      </div>
    </dl>

    <div
      v-if="card.histogram"
      class="ls-info-histogram"
      role="img"
      data-testid="live-layer-histogram"
      :aria-label="`Distribution de ${card.histogram.label} : ${card.histogram.countText} valeurs de ${card.histogram.minText} à ${card.histogram.maxText}`"
    >
      <p class="ls-hist-caption">Distribution · {{ card.histogram.label }}</p>
      <div class="ls-hist-bars">
        <span
          v-for="(bin, index) in card.histogram.bins"
          :key="index"
          class="ls-hist-bar"
          :class="{ empty: !bin.count, active: binActif(card, index) }"
          tabindex="0"
          role="img"
          :aria-label="libelleBin(bin)"
          :title="libelleBin(bin)"
          :style="{ height: `${bin.height}%` }"
          @mouseenter="focaliserBin(card.id, index)"
          @mouseleave="defocaliserBin(card.id, index)"
          @focus="focaliserBin(card.id, index)"
          @blur="defocaliserBin(card.id, index)"
        ></span>
      </div>
      <div class="ls-hist-scale" data-testid="live-histogram-readout">
        <template v-if="binFocalise(card)">
          <span
            >{{ binFocalise(card).fromText }} →
            {{ binFocalise(card).toText }}</span
          >
          <span>{{ binFocalise(card).count }} valeurs</span>
          <span>{{ binFocalise(card).share }} %</span>
        </template>
        <template v-else>
          <span>{{ card.histogram.minText }}</span>
          <span>{{ card.histogram.countText }} valeurs</span>
          <span>{{ card.histogram.maxText }}</span>
        </template>
      </div>
    </div>
    <div
      v-else-if="card.noMeasure"
      class="ls-info-histogram empty"
      data-testid="live-layer-no-measure"
    >
      <p class="ls-hist-empty">Pas de mesure numérique dans cette couche</p>
    </div>
  </article>
</template>
