<script>
export const meta = {
  description:
    'Catalogue des sources : recherche, filtres, ordre, liste virtualisée au clavier, état vide.',
};
</script>

<script setup>
/**
 * La liste est la seule zone qui monte et démonte des lignes : 34 px par ligne,
 * une fenêtre de 20 + marge, et une hauteur totale réservée pour que la barre
 * de défilement dise la vraie longueur du catalogue.
 */
import ChampFiltre from './ChampFiltre.vue';
import ComposantEtatVide from './ComposantEtatVide.vue';
import UiButton from '../../kit/UiButton.vue';
import { LIVE_SOURCE_COUNT } from '../../../live/registry.mjs';
import {
  formatLiveCount,
  liveSourceCard,
} from '../../../live/presentation.mjs';
import {
  HAUTEUR_LIGNE,
  attacherFenetre,
  descendantActif,
  erreurLigne,
  etatFiltres,
  filtreFamilleSources,
  filtreProtocole,
  ligneActive,
  lignesVisibles,
  modeTri,
  optionsFamilles,
  optionsProtocoles,
  ordresTriage,
  recherche,
  reinitialiserRecherche,
  resultats,
  selection,
  selectionner,
  seulementDessinees,
  surDefilement,
  surToucheListe,
} from '../etat/sources.js';
import { sourceRowDomId } from '../../liveSourcesPanel/queryState.js';
</script>

<template>
  <div class="bib-contrat ls-liste">
    <div class="ls-query-bar" data-testid="live-sources-query-bar">
      <ChampFiltre
        :modele-value="recherche"
        etiquette="Rechercher une source live"
        placeholder="Nom, identifiant, famille ou URL…"
        testid="live-sources-search"
        @update:modele-value="recherche = $event"
      />

      <div class="ls-filters">
        <select v-model="filtreFamilleSources" aria-label="Filtrer par famille">
          <option value="">Toutes les familles</option>
          <option
            v-for="family in optionsFamilles"
            :key="family.family"
            :value="family.family"
          >
            {{ family.family }} ({{ family.count }})
          </option>
        </select>
        <select v-model="filtreProtocole" aria-label="Filtrer par protocole">
          <option value="">Tous les protocoles</option>
          <option
            v-for="protocol in optionsProtocoles"
            :key="protocol.protocol"
            :value="protocol.protocol"
          >
            {{ protocol.label }} ({{ protocol.count }})
          </option>
        </select>
        <UiButton
          class="ls-chip"
          data-testid="live-sources-drawing-filter"
          :pressed="seulementDessinees"
          pressed-class="on"
          label="Dessinées"
          :native-title="false"
          @click="seulementDessinees = !seulementDessinees"
        >
          Dessinées
        </UiButton>
      </div>

      <div class="ls-query-meta">
        <p
          class="live-sources-count"
          data-testid="live-sources-count"
          role="status"
          aria-live="polite"
        >
          {{ formatLiveCount(resultats.length) }} /
          {{ formatLiveCount(LIVE_SOURCE_COUNT) }}
        </p>
        <label class="ls-sort">
          <span>Trier</span>
          <select
            v-model="modeTri"
            aria-label="Trier les sources"
            data-testid="live-sources-sort"
          >
            <option
              v-for="option in ordresTriage"
              :key="option.id"
              :value="option.id"
            >
              {{ option.label }}
            </option>
          </select>
        </label>
        <button
          v-if="etatFiltres.active"
          type="button"
          class="ls-filter-clear"
          data-testid="live-sources-clear-filters"
          @click="reinitialiserRecherche"
        >
          Effacer les filtres ({{ etatFiltres.count }})
        </button>
      </div>
    </div>

    <ComposantEtatVide
      v-if="!resultats.length"
      testid="live-sources-empty"
      glyphe="🔍"
      titre="Aucune source ne correspond"
      :texte="`${recherche ? `« ${recherche} »` : 'Aucun résultat'} avec ces filtres. Essayez un autre nom, une famille ou un protocole.`"
      action="Réinitialiser la recherche et les filtres"
      @action="reinitialiserRecherche"
    />

    <div
      v-else
      :ref="attacherFenetre"
      class="live-sources-window"
      data-testid="live-sources-list"
      role="listbox"
      tabindex="0"
      aria-label="Sources live"
      :aria-activedescendant="descendantActif"
      @scroll="surDefilement"
      @keydown="surToucheListe($event, selectionner)"
    >
      <div
        class="live-sources-space"
        role="presentation"
        :style="{ height: `${resultats.length * HAUTEUR_LIGNE}px` }"
      >
        <div
          v-for="row in lignesVisibles"
          :id="sourceRowDomId(row.entry.id)"
          :key="row.entry.id"
          role="option"
          class="live-sources-row"
          :class="{
            selected: selection?.id === row.entry.id,
            active: row.index === ligneActive,
            failed: Boolean(erreurLigne(row.entry)),
          }"
          :style="{ top: `${row.top}px` }"
          :data-source-id="row.entry.id"
          :aria-selected="String(selection?.id === row.entry.id)"
          :aria-posinset="row.index + 1"
          :aria-setsize="resultats.length"
          :title="erreurLigne(row.entry)"
          @click="selectionner(row.entry)"
        >
          <span
            class="ls-dot"
            :style="{ background: liveSourceCard(row.entry).accent }"
            aria-hidden="true"
          ></span>
          <span class="live-sources-name">{{ row.entry.name }}</span>
          <span
            v-if="erreurLigne(row.entry)"
            class="ls-row-error"
            aria-hidden="true"
            >⚠</span
          >
          <span class="live-sources-id">{{ row.entry.id }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
