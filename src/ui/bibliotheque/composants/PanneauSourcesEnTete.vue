<script>
export const meta = {
  description:
    'En-tête du panneau live : compteurs, notice serveur, fraîcheur par famille, actions globales et mesure de chaleur.',
};
</script>

<script setup>
/**
 * L'en-tête lit les compteurs de la vue filtrée, pas l'état brut : masquer une
 * couche par un filtre change les chiffres dans la même image.
 */
import UiButton from '../../kit/UiButton.vue';
import { t } from '../../../i18n/index.js';
import {
  appliquerPaire,
  basculerTout,
  chaleurActive,
  compteurs,
  couchesActives,
  couchesEnAttente,
  definirModeGlobal,
  formaterNombre,
  fraicheurFamilles,
  legende,
  mesuresChaleur,
  mesureChaleur,
  mesureChaleurB,
  nombreMesures,
  optionsMesureB,
  toutAffiche,
} from '../etat/couches.js';
import {
  corpsServeurRequis,
  resonderServeur,
  serveurAbsent,
  serveurEnCours,
} from '../etat/serveur.js';
</script>

<template>
  <div class="ls-entete bib-contrat">
    <div class="ls-counters" data-testid="live-sources-counters">
      <div class="ls-counter">
        <span>Sources</span>
        <strong>{{ formaterNombre(compteurs.sources) }}</strong>
      </div>
      <div class="ls-counter">
        <span>Couches</span>
        <strong>{{ formaterNombre(compteurs.layers) }}</strong>
      </div>
      <div class="ls-counter" :class="{ live: compteurs.active > 0 }">
        <span>Actives</span>
        <strong>{{ formaterNombre(compteurs.active) }}</strong>
      </div>
      <div class="ls-counter" :class="{ live: compteurs.points > 0 }">
        <span>Points</span>
        <strong>{{ formaterNombre(compteurs.points) }}</strong>
      </div>
      <div
        class="ls-counter wide"
        :class="{ live: nombreMesures > 0 }"
        data-testid="live-heat-measure-count"
      >
        <span>{{
          legende.bivariate ? 'Points croisés' : 'Mesures en chaleur'
        }}</span>
        <strong>
          {{
            legende.bivariate
              ? formaterNombre(legende.bivariate.total)
              : nombreMesures
          }}
        </strong>
      </div>
    </div>

    <div
      v-if="serveurAbsent"
      class="ls-server-notice"
      role="status"
      data-testid="live-sources-server-required"
    >
      <div class="ls-server-notice-head">
        <span class="ls-server-notice-glyph" aria-hidden="true">⚡</span>
        <div class="ls-server-notice-copy">
          <strong>{{ t('Server required') }}</strong>
          <p>{{ corpsServeurRequis }}</p>
        </div>
      </div>
      <UiButton
        class="ls-server-retry"
        data-testid="live-sources-server-retry"
        :disabled="serveurEnCours"
        @click="resonderServeur"
      >
        {{ serveurEnCours ? t('Checking…') : t('Check again') }}
      </UiButton>
    </div>

    <div class="ls-freshness" data-testid="live-family-freshness">
      <div class="ls-freshness-head">
        <span>Fraîcheur par famille</span>
        <span v-if="!fraicheurFamilles.length">aucune donnée</span>
      </div>
      <ul v-if="fraicheurFamilles.length">
        <li
          v-for="entry in fraicheurFamilles"
          :key="entry.family"
          :style="{ '--ls-accent': entry.accent }"
          :title="`${entry.family} · ${entry.layers} couche(s) · ${formaterNombre(entry.points)} points`"
        >
          <span class="ls-freshness-dot" aria-hidden="true"></span>
          <span class="ls-freshness-glyph" aria-hidden="true">{{
            entry.glyph
          }}</span>
          <span class="ls-freshness-name">{{ entry.label }}</span>
          <span class="ls-freshness-age">{{ entry.age }}</span>
        </li>
      </ul>
    </div>

    <div class="ls-actions">
      <UiButton
        class="ls-all"
        data-testid="live-sources-show-all"
        @click="basculerTout"
      >
        {{
          toutAffiche
            ? 'Tout masquer sur le globe'
            : 'Tout afficher sur le globe'
        }}
        <span v-if="couchesActives">{{ couchesActives }} actives</span>
        <span v-if="couchesEnAttente">{{ couchesEnAttente }} en attente</span>
      </UiButton>
      <UiButton
        class="ls-mode"
        data-testid="live-sources-heat"
        :pressed="chaleurActive"
        pressed-class="on"
        @click="definirModeGlobal(chaleurActive ? 'points' : 'heat')"
      >
        {{ chaleurActive ? 'Chaleur' : 'Points' }}
      </UiButton>
    </div>

    <div
      v-if="chaleurActive"
      class="ls-measure-row"
      data-testid="live-heat-measure"
    >
      <div class="ls-measure-field">
        <label for="ls-heat-measure">Mesure de la chaleur</label>
        <select
          id="ls-heat-measure"
          v-model="mesureChaleur"
          @change="appliquerPaire"
        >
          <option value="">{{
            legende.measured ? 'Par couche' : 'Densité de points'
          }}</option>
          <option
            v-for="entry in mesuresChaleur"
            :key="entry.key"
            :value="entry.key"
          >
            {{ entry.label
            }}<template v-if="entry.unit"> ({{ entry.unit }})</template> ·
            {{ formaterNombre(entry.count) }}
          </option>
        </select>
      </div>
      <div class="ls-measure-field">
        <label for="ls-heat-measure-b">Croiser avec</label>
        <select
          id="ls-heat-measure-b"
          v-model="mesureChaleurB"
          :disabled="!mesureChaleur"
          data-testid="live-heat-measure-b"
          @change="appliquerPaire"
        >
          <option value="">Aucune · mono-mesure</option>
          <option
            v-for="entry in optionsMesureB"
            :key="entry.key"
            :value="entry.key"
          >
            {{ entry.label
            }}<template v-if="entry.unit"> ({{ entry.unit }})</template> ·
            {{ formaterNombre(entry.count) }}
          </option>
        </select>
      </div>
    </div>
  </div>
</template>
