<script>
export const meta = {
  description:
    'Rangée d’onglets qui se replie au lieu de déborder : chaque onglet reste lisible et atteignable dans une colonne de 300px comme dans une feuille de 390px.',
};
</script>

<script setup>
/**
 * Les onglets d'une section. Le composant ne connaît pas les onglets : il reçoit
 * leur identifiant et leur libellé, et rend une rangée accessible. Il ne pose
 * aucune position absolue — la rangée est dans le flux de la section.
 */
defineProps({
  /** `[{ id, libelle, compteur?, testid? }]` */
  onglets: { type: Array, required: true },
  actif: { type: String, required: true },
  /** Le nom accessible du groupe. */
  etiquette: { type: String, default: '' },
});
const emit = defineEmits(['choisir']);
</script>

<template>
  <div
    class="bib-onglets bib-rangee"
    role="tablist"
    :aria-label="etiquette || undefined"
  >
    <button
      v-for="onglet in onglets"
      :key="onglet.id"
      type="button"
      role="tab"
      class="bib-onglet"
      :class="{ 'bib-onglet--actif': onglet.id === actif }"
      :aria-selected="String(onglet.id === actif)"
      :data-onglet="onglet.id"
      :data-testid="onglet.testid || undefined"
      @click="emit('choisir', onglet.id)"
    >
      <span class="bib-onglet__libelle">{{ onglet.libelle }}</span>
      <span v-if="onglet.compteur !== undefined" class="bib-onglet__compteur">{{
        onglet.compteur
      }}</span>
    </button>
  </div>
</template>
