<script>
export const meta = {
  description:
    'Studio de la bibliothèque : liste tous les composants du registre, leur catégorie, leur description, et en monte un à la demande.',
};
</script>

<script setup>
/**
 * Le studio est la preuve visible que la bibliothèque se résout par nom : il ne
 * connaît aucun composant à l'avance, il interroge le registre, affiche ce qu'il
 * trouve, et monte celui qu'on choisit avec `resoudreComposant`.
 *
 * Un composant qui exige des props se monte donc dans son état le plus pauvre —
 * c'est un aperçu de structure, pas une démonstration de chaque variante.
 */
import { computed, onMounted, ref, shallowRef } from 'vue';
import {
  decrireComposant,
  listerComposants,
  listerObjets,
  resoudreComposant,
} from '../registre.js';

const composants = ref([]);
const objets = ref([]);
const recherche = ref('');
const choisi = ref('');
const monte = shallowRef(null);
const erreur = ref('');

onMounted(async () => {
  composants.value = listerComposants();
  objets.value = listerObjets();
  const descriptions = await Promise.all(
    composants.value.map((entry) =>
      decrireComposant(entry.nom).catch(() => ''),
    ),
  );
  composants.value = composants.value.map((entry, index) => ({
    ...entry,
    description: descriptions[index],
  }));
});

const filtre = computed(() => {
  const terme = recherche.value.trim().toLowerCase();
  if (!terme) return composants.value;
  return composants.value.filter(
    (entry) =>
      entry.nom.toLowerCase().includes(terme) ||
      entry.categorie.toLowerCase().includes(terme) ||
      entry.description.toLowerCase().includes(terme),
  );
});

const categories = computed(() => {
  const compte = new Map();
  for (const entry of composants.value)
    compte.set(entry.categorie, (compte.get(entry.categorie) || 0) + 1);
  return [...compte.entries()].sort((gauche, droite) =>
    gauche[0].localeCompare(droite[0]),
  );
});

function monterComposant(nom) {
  erreur.value = '';
  choisi.value = nom;
  try {
    monte.value = resoudreComposant(nom);
  } catch (error) {
    monte.value = null;
    erreur.value = error?.message || String(error);
  }
}
</script>

<template>
  <section class="bib-studio" data-testid="bibliotheque-studio">
    <header class="bib-studio-head">
      <div>
        <h4>Bibliothèque</h4>
        <p>
          {{ composants.length }} composants · {{ objets.length }} objets ·
          {{ categories.map(([nom, n]) => `${nom} ${n}`).join(' · ') }}
        </p>
      </div>
      <input
        v-model="recherche"
        type="search"
        placeholder="Filtrer par nom, catégorie, description…"
        aria-label="Filtrer la bibliothèque"
        data-testid="bibliotheque-recherche"
      />
    </header>

    <ul class="bib-liste" data-testid="bibliotheque-liste">
      <li v-for="entry in filtre" :key="entry.nom">
        <button
          type="button"
          class="bib-entree"
          :class="{ on: choisi === entry.nom }"
          :data-composant="entry.nom"
          @click="monterComposant(entry.nom)"
        >
          <span class="bib-nom">{{ entry.nom }}</span>
          <span class="bib-categorie">{{ entry.categorie }}</span>
          <span class="bib-description">{{
            entry.description || 'sans description'
          }}</span>
        </button>
      </li>
    </ul>

    <div class="bib-apercu" data-testid="bibliotheque-apercu">
      <p v-if="!choisi" class="bib-vide">
        Choisissez un composant : il est chargé à la demande, par son nom.
      </p>
      <p v-else-if="erreur" class="bib-erreur">{{ erreur }}</p>
      <template v-else>
        <p class="bib-apercu-titre">{{ choisi }}</p>
        <component :is="monte" />
      </template>
    </div>
  </section>
</template>

<style scoped>
.bib-studio {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 10px;
  padding: 10px 0;
  /* The dialog frame never scrolls: this body does, so the header stays put. */
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.bib-studio-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}
.bib-studio-head h4 {
  margin: 0;
  font-size: 12px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  /* The dialog is a light surface: the old dark-theme fallbacks (#eaf2ff) made
     this label nearly invisible. Read the semantic tokens the dialog uses. */
  font-weight: 600;
  color: var(--text-body);
}
.bib-studio-head p {
  margin: 2px 0 0;
  font-size: 11px;
  color: var(--text-muted);
}
.bib-studio-head input {
  min-width: 0;
  flex: 1 1 180px;
  padding: 6px 9px;
  border: 1px solid var(--hairline-strong);
  border-radius: 8px;
  background: var(--surface-fill);
  color: var(--text-body);
  font: inherit;
  font-size: 11.5px;
}
.bib-liste {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: none;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.bib-entree {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 8px;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: var(--surface-fill);
  color: var(--text-body);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.bib-entree:hover,
.bib-entree.on {
  border-color: var(--accent-ink);
}
.bib-nom {
  font-size: 11.5px;
  color: var(--text-body);
}
.bib-categorie {
  font-size: 10px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-faint);
}
.bib-description {
  grid-column: 1 / -1;
  font-size: 10.5px;
  line-height: 1.35;
  color: var(--text-muted);
}
.bib-apercu {
  min-height: 48px;
  padding: 8px;
  border: 1px dashed var(--hairline-strong);
  border-radius: 10px;
}
.bib-vide,
.bib-erreur {
  margin: 0;
  font-size: 11px;
  color: var(--text-muted);
}
.bib-erreur {
  color: var(--state-danger);
}
.bib-apercu-titre {
  margin: 0 0 6px;
  font-size: 10.5px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-faint);
}
</style>
