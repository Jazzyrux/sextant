<script>
export const meta = {
  description:
    'Cadre d’une section de panneau : un en-tête qui reste en place, un corps borné, un pied facultatif. Le corps ne peint jamais hors du cadre.',
};
</script>

<script setup>
/**
 * Le cadre intérieur d'un panneau. Le châssis (UiPanel) possède le panneau ;
 * ce composant possède la section : son titre, son compteur, ses actions et son
 * contenu.
 *
 * Par défaut le corps est le seul scroller de la section : la grille
 * `auto minmax(0, 1fr) auto` empêche un enfant de pousser le pied dehors.
 * `defilant: false` laisse le panneau hôte défiler (une section dans un
 * panneau qui a déjà son scroller ne crée pas un second scroll imbriqué).
 */
defineProps({
  titre: { type: String, required: true },
  sousTitre: { type: String, default: '' },
  /** Un identifiant DOM stable, pour les tests et les ancres. */
  id: { type: String, default: undefined },
  /** Le corps est le scroller de la section (vrai par défaut). */
  defilant: { type: Boolean, default: true },
  /** La section est dans une carte : pas de second cadre, pas de fond. */
  integre: { type: Boolean, default: false },
});
</script>

<template>
  <section
    :id="id"
    class="bib-panneau bib-contrat"
    :class="{ 'bib-panneau--statique': !defilant }"
    :data-integre="integre ? '' : undefined"
  >
    <header class="bib-panneau__entete">
      <div class="bib-panneau__titres">
        <h3 class="bib-panneau__titre">{{ titre }}</h3>
        <p v-if="sousTitre" class="bib-panneau__sous-titre">{{ sousTitre }}</p>
      </div>
      <div
        v-if="$slots.actions"
        class="bib-panneau__actions bib-rangee bib-rangee--centre"
      >
        <slot name="actions" />
      </div>
    </header>

    <div class="bib-panneau__corps" data-panel-scroller>
      <slot />
    </div>

    <footer v-if="$slots.pied" class="bib-panneau__pied">
      <slot name="pied" />
    </footer>
  </section>
</template>
