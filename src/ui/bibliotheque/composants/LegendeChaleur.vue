<script>
export const meta = {
  description:
    'Légende de chaleur hors du panneau : croisement bivarié, grille de densité lue case par case, familles dessinées.',
};
</script>

<script setup>
/**
 * La légende est téléportée dans le corps : elle accompagne le globe, pas le
 * panneau, et doit rester lisible quand le panneau est replié. Une seule case de
 * densité est lue à la fois, avec ses bornes exactes.
 */
import { computed } from 'vue';
import {
  compteurs,
  defocaliserDensite,
  densiteActive,
  focaliserDensite,
  formaterNombre,
  legende,
} from '../etat/couches.js';
import { fichePoint, ancrePoint } from '../etat/globe.js';

const visible = computed(
  () => legende.value.visible && !(fichePoint.value && ancrePoint.value.mobile),
);
</script>

<template>
  <Teleport to="body">
    <aside
      v-if="visible"
      class="ls-heat-legend bib-contrat"
      :class="{ bivariate: legende.bivariate }"
      data-testid="live-heat-legend"
      :style="{ '--ls-heat': legende.accent }"
      :aria-hidden="legende.bivariate ? 'false' : 'true'"
    >
      <template v-if="legende.bivariate">
        <header>
          <span>Croisement</span>
          <strong>{{ formaterNombre(legende.bivariate.total) }}</strong>
        </header>
        <p class="ls-bivariate-axis">
          <span>Lignes · {{ legende.bivariate.labelA }}</span>
          <span>Colonnes · {{ legende.bivariate.labelB }}</span>
        </p>
        <div class="ls-bivariate-grid" data-testid="live-heat-bivariate-legend">
          <span
            v-for="cell in legende.bivariate.cells"
            :key="cell.index"
            class="ls-bivariate-cell"
            :style="{ '--cell': cell.color, '--ink': cell.ink }"
            :data-testid="`live-bivariate-cell-${cell.aClass}-${cell.bClass}`"
            :title="`${cell.label} : ${formaterNombre(cell.count)} points`"
            :aria-label="`${cell.label} : ${formaterNombre(cell.count)} points`"
          >
            <strong>{{ formaterNombre(cell.count) }}</strong>
            <small>{{ cell.shortLabel }}</small>
          </span>
        </div>
        <p class="ls-heat-caption">
          {{ legende.bivariate.caption }} · {{ legende.bivariate.labelA }} ×
          {{ legende.bivariate.labelB }}
        </p>
        <div
          v-if="legende.bivariate.density"
          class="ls-density"
          data-testid="live-bivariate-density"
        >
          <div class="ls-density-head">
            <span>
              Densité {{ legende.bivariate.density.size }} ×
              {{ legende.bivariate.density.size }}
            </span>
            <strong>{{
              formaterNombre(legende.bivariate.density.total)
            }}</strong>
          </div>
          <p class="ls-density-axis">
            <span>
              Lignes · {{ legende.bivariate.density.labelA }}
              {{ legende.bivariate.density.minAText }} →
              {{ legende.bivariate.density.maxAText }}
            </span>
            <span>
              Colonnes · {{ legende.bivariate.density.labelB }}
              {{ legende.bivariate.density.minBText }} →
              {{ legende.bivariate.density.maxBText }}
            </span>
          </p>
          <div
            class="ls-density-grid"
            role="group"
            :aria-label="`Densité ${legende.bivariate.density.size} par ${legende.bivariate.density.size} du croisement : ${legende.bivariate.density.total} points`"
          >
            <button
              v-for="cell in legende.bivariate.density.cells"
              :key="cell.index"
              type="button"
              class="ls-density-cell"
              :style="{ '--share': `${cell.share}%`, '--ink': cell.ink }"
              :data-testid="`live-density-cell-${cell.row}-${cell.column}`"
              :title="cell.label"
              :aria-label="cell.label"
              @mouseenter="focaliserDensite(cell.index)"
              @mouseleave="defocaliserDensite(cell.index)"
              @focus="focaliserDensite(cell.index)"
              @blur="defocaliserDensite(cell.index)"
              @click="focaliserDensite(cell.index)"
            >
              <span v-if="cell.count">{{ cell.count }}</span>
            </button>
          </div>
          <p class="ls-density-readout" data-testid="live-density-readout">
            <template v-if="densiteActive">
              {{ densiteActive.aText }} · {{ densiteActive.bText }} ·
              <strong>{{ densiteActive.count }} points</strong>
            </template>
            <template v-else
              >Survolez une case pour les bornes exactes</template
            >
          </p>
        </div>
      </template>

      <template v-else>
        <header>
          <span>{{
            legende.measure
              ? legende.measure.label
              : legende.measured
                ? 'Chaleur par mesure'
                : 'Densité de points'
          }}</span>
          <strong>{{
            formaterNombre(
              legende.measure ? legende.measure.count : legende.points,
            )
          }}</strong>
        </header>
        <div class="ls-heat-scale"></div>
        <div class="ls-heat-labels">
          <span>{{
            legende.measure ? legende.measure.minText : 'Faible'
          }}</span>
          <span>{{ legende.measure ? legende.measure.maxText : 'Forte' }}</span>
        </div>
        <p v-if="legende.crossingUnavailable" class="ls-heat-caption">
          Croisement indisponible · aucune couche visible ne publie les deux
          mesures
        </p>
        <p v-if="legende.measure" class="ls-heat-caption">
          {{ legende.measure.caption }}
        </p>
        <p v-else-if="legende.measured" class="ls-heat-caption">
          {{ formaterNombre(legende.points) }} points en chaleur sur
          {{ formaterNombre(compteurs.points) }} dessinés ·
          {{ legende.measures.length }}
          {{ legende.measures.length > 1 ? 'mesures' : 'mesure' }}
        </p>
      </template>

      <ul v-if="legende.families.length" class="ls-heat-families">
        <li
          v-for="family in legende.families.slice(0, 4)"
          :key="`${family.family}-${family.measureKey || 'x'}`"
          :title="`${family.family}${family.measureLabel ? ` · ${family.measureLabel}` : ''} · ${formaterNombre(family.points)} points`"
        >
          <span
            class="ls-heat-dot"
            :style="{ background: family.accent }"
            aria-hidden="true"
          ></span>
          <span class="ls-heat-glyph" aria-hidden="true">{{
            family.glyph
          }}</span>
          <span class="ls-heat-name">{{
            family.measureLabel && !legende.measure
              ? family.measureLabel
              : family.family
          }}</span>
          <span class="ls-heat-count">{{ formaterNombre(family.points) }}</span>
        </li>
        <li
          v-if="legende.families.length > 3"
          class="ls-heat-more"
          :title="
            legende.families
              .slice(3)
              .map((family) => `${family.family} (${family.points})`)
              .join(' · ')
          "
        >
          +{{ legende.families.length - 3 }} familles
        </li>
      </ul>
      <p v-else>Aucun point tracé pour l'instant</p>
    </aside>
  </Teleport>
</template>
