<script>
export const meta = {
  description:
    'Carte générique d’un élément de liste : titre, métadonnées, texte, actions. Son contenu est centré dans la carte et la carte se replie dans une colonne étroite.',
};
</script>

<script setup>
/**
 * Une carte. Elle est un conteneur de requête à elle seule : son en-tête passe
 * sur deux lignes quand elle est étroite, sans jamais déborder de son cadre.
 */
defineProps({
  titre: { type: String, required: true },
  /** Une précision courte : catégorie, source, statut. */
  precision: { type: String, default: '' },
  /** Une teinte de statut facultative : `neutre`, `accent`, `alerte`. */
  ton: { type: String, default: 'neutre' },
});
</script>

<template>
  <article class="bib-carte bib-contrat" :data-ton="ton">
    <header class="bib-carte__entete">
      <h4 class="bib-carte__titre">{{ titre }}</h4>
      <span v-if="precision" class="bib-carte__meta">{{ precision }}</span>
    </header>
    <div v-if="$slots.default" class="bib-carte__corps">
      <slot />
    </div>
    <footer v-if="$slots.actions" class="bib-carte__actions bib-rangee">
      <slot name="actions" />
    </footer>
  </article>
</template>
