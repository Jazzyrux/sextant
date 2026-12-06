<script>
export const meta = {
  description:
    'État vide d’un panneau : glyphe, titre, explication et une action de retour.',
};
</script>

<script setup>
/**
 * Un état vide utile : il dit ce qui manque, avec quelle recherche, et propose
 * le geste qui remet le panneau dans un état où il y a quelque chose à voir.
 */
defineProps({
  glyphe: { type: String, default: '⌕' },
  titre: { type: String, required: true },
  texte: { type: String, default: '' },
  action: { type: String, default: '' },
  testid: { type: String, default: '' },
});

defineEmits(['action']);
</script>

<template>
  <div class="cev bib-contrat" :data-testid="testid || undefined">
    <span class="cev-glyph" aria-hidden="true">{{ glyphe }}</span>
    <strong>{{ titre }}</strong>
    <p v-if="texte">{{ texte }}</p>
    <button
      v-if="action"
      type="button"
      class="cev-action"
      @click="$emit('action')"
    >
      {{ action }}
    </button>
  </div>
</template>

<style scoped>
.cev {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 18px 14px;
  text-align: center;
  color: var(--text-dim, #9fb0c6);
}
.cev-glyph {
  font-size: 22px;
  line-height: 1;
  color: var(--text-faint, #6d7f95);
}
.cev strong {
  color: var(--text-strong, #eaf2ff);
  font-size: 12px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.cev p {
  margin: 0;
  max-width: 34ch;
  font-size: 11.5px;
  line-height: 1.45;
}
.cev-action {
  margin-top: 4px;
  padding: 6px 12px;
  border: 1px solid var(--border-strong, #2c3a4d);
  border-radius: 999px;
  background: var(--surface-2, #101722);
  color: inherit;
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.cev-action:hover {
  border-color: var(--accent, #8be9ff);
  color: var(--text-strong, #eaf2ff);
}
</style>
