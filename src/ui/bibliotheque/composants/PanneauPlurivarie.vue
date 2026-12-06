<script>
export const meta = {
  description:
    'Bloc plurivarié : choix des champs, champ cible, croisement, prévision +6 h, rétro-test et résultat.',
};
</script>

<script setup>
/**
 * Le bloc entier vient du moteur existant : les champs proposés sont ceux que
 * les instantanés publient, et le résultat n'apparaît que si le calcul en rend
 * un. Le mode automatique se met en pause dès qu'un choix est manuel.
 */
import UiButton from '../../kit/UiButton.vue';
import {
  automatique,
  champCible,
  champs,
  champsSelectionnes,
  basculerChamp,
  definirAuto,
  definirChampCible,
  erreur,
  erreurAuto,
  lancer,
  libelleChamp,
  libelleCourt,
  metrique,
  occupe,
  resumeChamps,
} from '../etat/plurivarie.js';
</script>

<template>
  <details class="ls-pluri bib-contrat" open data-testid="live-plurivariate">
    <summary>
      <span>Plurivarié</span>
      <span class="ls-pluri-count">{{ resumeChamps }}</span>
      <UiButton
        class="ls-chip"
        data-testid="live-pluri-auto"
        :pressed="automatique"
        pressed-class="on"
        :native-title="false"
        :label="
          automatique
            ? 'Prévision automatique active — cliquez pour passer en manuel'
            : 'Mode manuel — cliquez pour reprendre la prévision automatique'
        "
        @click.prevent.stop="definirAuto(!automatique)"
      >
        {{ automatique ? 'AUTO' : 'MANUEL' }}
      </UiButton>
    </summary>

    <p v-if="!champs.length" class="ls-pluri-empty">
      Activez une couche live publiant un historique (Open-Meteo Cities) pour
      croiser plus de deux champs.
    </p>

    <template v-else>
      <div class="ls-pluri-fields">
        <button
          v-for="key in champs"
          :key="key"
          type="button"
          class="ls-pluri-field"
          :class="{ on: champsSelectionnes.includes(key) }"
          :aria-pressed="String(champsSelectionnes.includes(key))"
          :title="libelleChamp(key)"
          @click="basculerChamp(key)"
        >
          {{ libelleChamp(key) }}
        </button>
      </div>

      <div class="ls-pluri-controls">
        <label class="ls-pluri-target">
          Champ cible
          <select
            :value="champCible"
            data-testid="live-pluri-target"
            @change="definirChampCible($event.target.value)"
          >
            <option v-for="key in champs" :key="key" :value="key">
              {{ libelleChamp(key) }}
            </option>
          </select>
        </label>
        <div class="ls-pluri-actions">
          <button
            type="button"
            data-testid="live-pluri-cross"
            :disabled="champsSelectionnes.length < 3 || occupe"
            @click="lancer('cross')"
          >
            Croiser {{ champsSelectionnes.length }} champs
          </button>
          <button
            type="button"
            data-testid="live-pluri-forecast"
            :disabled="champsSelectionnes.length < 3 || occupe"
            @click="lancer('forecast')"
          >
            Prévoir +6 h
          </button>
          <button
            type="button"
            data-testid="live-pluri-backtest"
            :disabled="champsSelectionnes.length < 3 || occupe"
            @click="lancer('backtest')"
          >
            Backtest
          </button>
        </div>
      </div>

      <p v-if="erreur" class="ls-pluri-error">{{ erreur }}</p>
      <p
        v-if="erreurAuto"
        class="ls-pluri-error"
        data-testid="live-pluri-auto-error"
      >
        Auto : {{ erreurAuto }}
      </p>

      <div
        v-if="metrique"
        class="ls-pluri-result"
        data-testid="live-pluri-result"
      >
        <div class="ls-pluri-headline">
          <strong>
            {{ metrique.main }}
            {{ metrique.kind === 'cross' ? 'points croisés' : 'points' }}
          </strong>
          <span>{{ metrique.caption }}</span>
          <span
            v-if="metrique.auto && metrique.confidence !== null"
            class="ls-pluri-count"
            data-testid="live-pluri-confidence"
          >
            Confiance {{ Math.round(metrique.confidence * 100) }} %
          </span>
        </div>

        <div v-if="metrique.kind === 'cross'" class="ls-pluri-cells">
          <span
            v-for="cell in metrique.cells"
            :key="cell.index"
            :title="cell.label"
            :class="{ empty: !cell.count }"
          >
            {{ cell.shortLabel }}<b>{{ cell.count }}</b>
          </span>
        </div>

        <div v-if="metrique.kind === 'cross'" class="ls-pluri-projections">
          <div
            v-for="projection in metrique.projections"
            :key="`${projection.a}-${projection.b}`"
          >
            <span>
              {{ libelleCourt(projection.a) }} ×
              {{ libelleCourt(projection.b) }}
            </span>
            <div>
              <b
                v-for="cell in projection.cells"
                :key="cell.index"
                :title="cell.label"
                >{{ cell.count }}</b
              >
            </div>
          </div>
        </div>

        <p v-if="metrique.kind === 'cross'" class="ls-pluri-legend">
          F = faible · É = élevé pour chaque champ, seuil à la médiane des
          points ; les paires se lisent faible/faible → élevé/élevé.
        </p>

        <div v-else class="ls-pluri-forecast">
          <div class="ls-pluri-metrics">
            <span
              >MAE <b>{{ metrique.mae?.toFixed(2) }}</b></span
            >
            <span
              >RMSE <b>{{ metrique.rmse?.toFixed(2) }}</b></span
            >
          </div>
          <div class="ls-pluri-points">
            <div class="ls-pluri-point head">
              <span>Ville</span><span>Prédit</span><span>Observé</span
              ><span>|erreur|</span>
            </div>
            <div
              v-for="point in metrique.points.slice(0, 4)"
              :key="point.id"
              class="ls-pluri-point"
            >
              <span>{{ point.name }}</span>
              <span>{{ point.predicted.toFixed(1) }}</span>
              <span>{{ point.actual.toFixed(1) }}</span>
              <span>{{ point.error.toFixed(1) }}</span>
            </div>
            <span class="ls-pluri-more">
              {{ Math.min(4, metrique.points.length) }} sur
              {{ metrique.points.length }} · cible
              {{ libelleChamp(metrique.target) }}
            </span>
          </div>
        </div>
      </div>
    </template>
  </details>
</template>
