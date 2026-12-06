<script>
export const meta = {
  description:
    'Champ de recherche d’une section : pleine largeur de son conteneur, étiquette lue par les lecteurs d’écran, jamais recouvert par une rangée de puces.',
};
</script>

<script setup>
/**
 * Un champ de filtre. Il occupe sa propre ligne : la rangée de puces qui
 * l'accompagne est un frère, pas un voisin positionné par-dessus.
 */
defineProps({
  modeleValue: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  etiquette: { type: String, default: '' },
  /** L'étiquette est lue par les lecteurs d'écran sans être peinte. */
  etiquetteMasquee: { type: Boolean, default: true },
  /** Un identifiant de test stable, posé sur l'input. */
  testid: { type: String, default: '' },
});
const emit = defineEmits(['update:modeleValue']);
</script>

<template>
  <label class="bib-champ">
    <span
      :class="{ 'bib-champ__etiquette--masquee': etiquetteMasquee }"
      class="bib-champ__etiquette"
      >{{ etiquette }}</span
    >
    <input
      :value="modeleValue"
      type="search"
      class="bib-champ__saisie"
      :placeholder="placeholder"
      :data-testid="testid || undefined"
      autocomplete="off"
      spellcheck="false"
      @input="emit('update:modeleValue', $event.target.value)"
    />
  </label>
</template>
