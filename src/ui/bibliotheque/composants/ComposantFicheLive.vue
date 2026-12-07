<script>
export const meta = {
  description:
    'Fiche d’une entité live : en-tête accentué, faits étiquetés, mesures publiées, zone d’actions.',
};
</script>

<script setup>
/**
 * La même fiche sert au panneau et au point cliqué sur le globe : un en-tête
 * accentué, des faits étiquetés, les mesures réellement publiées, puis les
 * actions que l'appelant décide.
 */
defineProps({
  titre: { type: String, required: true },
  sousTitre: { type: String, default: '' },
  glyphe: { type: String, default: '' },
  accent: { type: String, default: '' },
  faits: { type: Array, default: () => [] },
  mesures: { type: Array, default: () => [] },
});
</script>

<template>
  <div class="bib-contrat ls-fiche">
    <header class="ls-card-head">
      <span
        class="ls-card-glyph"
        :style="accent ? { '--ls-accent': accent } : undefined"
        aria-hidden="true"
        >{{ glyphe }}</span
      >
      <div class="ls-card-title">
        <h4>{{ titre }}</h4>
        <p>{{ sousTitre }}</p>
      </div>
    </header>

    <div v-if="faits.length" class="ls-card-facts">
      <div v-for="fait in faits" :key="fait.label" class="ls-fact">
        <span>{{ fait.label }}</span>
        <strong>{{ fait.value }}</strong>
      </div>
    </div>

    <div v-if="mesures.length" class="ls-measures">
      <div v-for="mesure in mesures" :key="mesure.label" class="ls-measure">
        <span>{{ mesure.label }}</span>
        <strong :title="String(mesure.value)">{{ mesure.value }}</strong>
      </div>
    </div>
    <slot />
  </div>
</template>
