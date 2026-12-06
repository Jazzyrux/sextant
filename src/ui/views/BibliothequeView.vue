<script>
export const meta = {
  description:
    'Studio de la bibliothèque front : liste les composants et les objets du registre, et monte celui qu’on choisit par son nom.',
};
</script>

<script setup>
/**
 * La bibliothèque n'est utile que si on la voit : ce lanceur ouvre le studio du
 * registre, qui ne connaît aucun composant à l'avance et les charge un par un.
 */
import { onBeforeUnmount, ref } from 'vue';

import ComposantCatalogue from '../bibliotheque/composants/ComposantCatalogue.vue';

const ouvert = ref(false);
const dialogue = ref(null);

function ouvrir() {
  ouvert.value = true;
  dialogue.value?.showModal?.();
}

function fermer() {
  dialogue.value?.close?.();
  ouvert.value = false;
}

function surFermeture() {
  ouvert.value = false;
}

onBeforeUnmount(() => {
  dialogue.value?.close?.();
});
</script>

<template>
  <button
    type="button"
    class="bib-lanceur"
    :aria-expanded="ouvert"
    aria-haspopup="dialog"
    data-bibliotheque-lanceur
    @click="ouvrir"
  >
    <span class="material-symbols-outlined" aria-hidden="true">category</span>
    <span class="bib-lanceur__mot">Bibliothèque</span>
  </button>

  <dialog
    ref="dialogue"
    class="bib-dialogue"
    aria-labelledby="bib-titre"
    data-bibliotheque-dialogue
    @close="surFermeture"
  >
    <header class="bib-dialogue__entete">
      <div class="bib-dialogue__titres">
        <h2 id="bib-titre">Bibliothèque d’objets et de composants</h2>
        <p class="bib-dialogue__sous">
          Chaque composant est un fichier court, résolu par son nom : rien n’est importé
          à l’avance, rien n’est chargé tant qu’on ne l’affiche pas.
        </p>
      </div>
      <button
        type="button"
        class="bib-dialogue__fermer"
        aria-label="Fermer"
        data-bibliotheque-fermer
        @click="fermer"
      >
        <span class="material-symbols-outlined" aria-hidden="true">close</span>
      </button>
    </header>

    <ComposantCatalogue />
  </dialog>
</template>

<style scoped>
.bib-lanceur {
  position: fixed;
  inset-block-end: calc(env(safe-area-inset-bottom, 0px) + 124px);
  inset-inline-start: var(--space-3);
  z-index: 60;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  max-width: calc(100vw - 2 * var(--space-3));
  padding: 0 12px;
  border: 1px solid var(--hairline-strong);
  border-radius: var(--radius-pill);
  background: var(--surface-glass);
  color: var(--text-body);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  backdrop-filter: blur(14px);
  box-shadow: var(--elevation-card);
  cursor: pointer;
}

.bib-lanceur:hover {
  background: var(--surface-fill-hover);
}

.bib-dialogue {
  /* The page-wide reset zeroes `margin`, and that margin is exactly what
     centres a native <dialog> on `inset: 0`: without it the sheet pins itself
     to the top-left corner. Restored, then bounded to the viewport so the
     frame never exceeds it and the studio scrolls inside instead. */
  margin: auto;
  width: min(1180px, calc(100vw - 32px));
  max-width: calc(100vw - 32px);
  max-height: min(92dvh, 900px);
  height: fit-content;
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  border: 1px solid var(--hairline);
  border-radius: var(--radius-dialog);
  background: var(--surface-solid);
  color: var(--text-body);
  box-shadow: var(--elevation-dialog);
  overflow: hidden;
  overscroll-behavior: contain;
}

.bib-dialogue::backdrop {
  background: var(--surface-scrim);
  backdrop-filter: blur(6px);
}

.bib-dialogue__entete {
  flex: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  min-width: 0;
  padding-block-end: var(--space-3);
  border-block-end: 1px solid var(--hairline);
}

.bib-dialogue__titres {
  min-width: 0;
}

.bib-dialogue__titres h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  letter-spacing: 0.01em;
}

.bib-dialogue__sous {
  margin: 4px 0 0;
  max-width: 70ch;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-muted);
}

.bib-dialogue__fermer {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-control);
  background: var(--surface-fill);
  color: var(--text-muted);
  cursor: pointer;
}
</style>
