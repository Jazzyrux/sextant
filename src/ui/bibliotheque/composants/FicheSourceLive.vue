<script>
export const meta = {
  description:
    'Fiche de la source sélectionnée : identité, faits, mesures lues, erreurs et actions vers le globe.',
};
</script>

<script setup>
/**
 * La fiche lit la sélection du catalogue ; elle ne la modifie pas. Les deux
 * actions (voir sur le globe, afficher la couche) sont déléguées au panneau,
 * qui possède la caméra et le gestionnaire.
 */
import ComposantFicheLive from './ComposantFicheLive.vue';
import { t } from '../../../i18n/index.js';
import {
  coucheSelectionnee,
  erreurLisible,
  etatApercu,
  echec,
} from '../etat/sources.js';

defineProps({
  fiche: { type: Object, required: true },
  apercu: { type: Object, default: null },
});

defineEmits(['voir', 'basculer']);
</script>

<template>
  <article class="ls-card bib-contrat" data-testid="live-sources-preview">
    <ComposantFicheLive
      :titre="fiche.title"
      :sous-titre="fiche.subtitle"
      :glyphe="fiche.glyph"
      :accent="fiche.accent"
      :faits="fiche.facts"
      :mesures="
        etatApercu === 'ready' && apercu
          ? Object.entries(apercu.props).map(([label, value]) => ({
              label,
              value,
            }))
          : []
      "
    >
      <p v-if="etatApercu === 'loading'" class="ls-card-note"
        >Lecture de la source…</p
      >
      <p v-else-if="etatApercu === 'empty'" class="ls-card-note">
        Cette source ne publie aucune mesure.
      </p>
      <p v-else-if="etatApercu === 'server'" class="ls-card-note error">
        {{ t('This source needs the Sextant server.') }}
      </p>
      <p v-else-if="etatApercu === 'error'" class="ls-card-note error">
        {{ erreurLisible(echec) }}
      </p>
      <p
        v-if="coucheSelectionnee?.error"
        class="ls-card-note error"
        role="status"
        data-testid="live-source-error"
      >
        {{
          t('Last error: {error}', {
            error: erreurLisible(coucheSelectionnee.error),
          })
        }}
      </p>

      <footer class="ls-card-actions">
        <button type="button" class="primary" @click="$emit('voir')"
          >Voir sur le globe</button
        >
        <button
          type="button"
          :disabled="!coucheSelectionnee"
          @click="$emit('basculer')"
        >
          {{ coucheSelectionnee?.enabled ? 'Masquer' : 'Afficher' }} la couche
        </button>
      </footer>
      <p v-if="coucheSelectionnee" class="ls-card-foot">
        {{ coucheSelectionnee.glyph }} {{ coucheSelectionnee.name }} ·
        {{ coucheSelectionnee.countText }} tracés · {{ coucheSelectionnee.age }}
      </p>
    </ComposantFicheLive>
  </article>
</template>
