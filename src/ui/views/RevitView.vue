<script>
export const meta = {
  description:
    'Rendu 3D des modèles Revit : lit le pont MCP, liste les éléments publiés, dessine les volumes et laisse choisir un niveau.',
};
</script>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';

import { t } from '../../i18n/index.js';

import RevitLevelStrip from '../bibliotheque/composants/RevitLevelStrip.vue';
import RevitScene from '../bibliotheque/composants/RevitScene.vue';
import { GEOMETRIE_DEMO, demonstrationDemandee } from '../revit3d/fixture.js';
import { SANS_GEOMETRIE, enveloppe, primitivesDepuisGeometrie } from '../revit3d/geometrie.js';
import { CLE_PONT, adressePont, lirePontRevit } from '../revit3d/pont.js';
import { depuisPont } from '../bibliotheque/objets/element-revit.js';

/**
 * The Revit 3D view: a launcher, a dialog, and one honest read of the bridge.
 *
 * The address is the operator's (page query, built variable, this browser); the
 * bridge is read once on open and again on demand. What it publishes decides
 * what exists: elements listed, extents drawn, and the level strip built from
 * the levels the bridge published or, failing that, from the levels the drawn
 * elements carry.
 */
const ouvert = ref(false);
const dialogue = ref(null);
const adresse = ref(adressePont() ?? '');
const chargement = ref(false);
const lecture = shallowRef(null);
const niveau = ref(null);
const selection = ref(null);
const recherche = ref('');
const actionne = ref(null);
/** La maquette de démonstration est un jeu synthétique, jamais un modèle lu. */
const demo = ref(false);

const resultat = computed(() => lecture.value);
const geometrie = computed(() => resultat.value?.geometrie ?? null);
const normalisee = computed(() => primitivesDepuisGeometrie(geometrie.value));
const primitives = computed(() => normalisee.value.primitives);
const ignorees = computed(() => normalisee.value.ignorees);
const motif = computed(() => {
  if (resultat.value && !resultat.value.ok) return resultat.value.motif;
  if (geometrie.value === null) return SANS_GEOMETRIE;
  return normalisee.value.motif;
});
const boite = computed(() => enveloppe(primitives.value));

const dessines = computed(() => {
  const ids = new Set();
  for (const primitive of primitives.value) {
    if (primitive.elementId != null) ids.add(String(primitive.elementId));
  }
  return ids;
});

const elements = computed(() =>
  (resultat.value?.elements ?? [])
    .map((ligne) => depuisPont(ligne, dessines.value))
    .filter((element) => {
      const terme = recherche.value.trim().toLowerCase();
      if (!terme) return true;
      return [element.elementId, element.categorie, element.famille, element.type, element.niveau]
        .join(' ')
        .toLowerCase()
        .includes(terme);
    }),
);

const niveaux = computed(() => {
  if (normalisee.value.niveaux.length) return normalisee.value.niveaux;
  const vus = new Map();
  for (const primitive of primitives.value) {
    if (!primitive.niveau || vus.has(primitive.niveau)) continue;
    vus.set(primitive.niveau, { nom: primitive.niveau, elevation: null });
  }
  return [...vus.values()];
});

const comptes = computed(() => {
  const parNiveau = {};
  for (const primitive of primitives.value) {
    if (!primitive.niveau) continue;
    parNiveau[primitive.niveau] = (parNiveau[primitive.niveau] ?? 0) + 1;
  }
  return parNiveau;
});

/** Primitives of the active level; `null` means the whole model. */
const primitivesAffichees = computed(() =>
  niveau.value === null
    ? primitives.value
    : primitives.value.filter((primitive) => primitive.niveau === niveau.value),
);

const elementsAffiches = computed(() =>
  niveau.value === null
    ? elements.value
    : elements.value.filter((element) => element.niveau === niveau.value),
);

const statut = computed(() => {
  if (chargement.value) return { ton: 'attente', texte: 'Lecture du pont…' };
  if (demo.value)
    return {
      ton: 'partiel',
      texte: `Maquette de démonstration — ${primitives.value.length} volume(s) de géométrie synthétique, pas un modèle Revit réel.`,
    };
  if (!resultat.value) return { ton: 'repos', texte: 'Pont non lu' };
  if (!resultat.value.ok)
    return { ton: 'erreur', texte: resultat.value.detail || resultat.value.motif || 'Échec' };
  if (motif.value === SANS_GEOMETRIE)
    return {
      ton: 'partiel',
      texte: `${resultat.value.elements.length} élément(s) publié(s), aucune étendue : rien n’est dessiné.`,
    };
  return {
    ton: 'ok',
    texte: `${primitives.value.length} volume(s) · ${resultat.value.elements.length} élément(s) · ${resultat.value.outils.length} outil(s)`,
  };
});

const emprise = computed(() => {
  if (!boite.value) return null;
  const [x, y, z] = boite.value.taille;
  const arrondi = (value) => `${Math.round(value * 10) / 10} m`;
  return `${arrondi(x)} × ${arrondi(y)} × ${arrondi(z)}`;
});

/**
 * Charge la maquette de démonstration : mêmes primitives, même scène, même
 * chemin de rendu que le pont — seule la provenance change, et elle est dite.
 */
function activerDemo() {
  demo.value = true;
  selection.value = null;
  niveau.value = null;
  lecture.value = {
    ok: true,
    motif: null,
    detail: null,
    url: 'fixture',
    outils: ['get_geometry'],
    elements: GEOMETRIE_DEMO.elements,
    geometrie: GEOMETRIE_DEMO,
  };
}

async function lire() {
  const cible = adresse.value.trim();
  if (!cible) return;
  demo.value = false;
  chargement.value = true;
  actionne.value = null;
  try {
    try {
      globalThis.localStorage?.setItem?.(CLE_PONT, cible);
    } catch {
      // Storage refused; the address still applies for this read.
    }
    lecture.value = await lirePontRevit(cible, { limit: 500 });
    selection.value = null;
    niveau.value = null;
    actionne.value = new Date();
  } finally {
    chargement.value = false;
  }
}

function ouvrir() {
  ouvert.value = true;
  dialogue.value?.showModal?.();
  if (adresse.value && resultat.value === null) lire();
}

function fermer() {
  dialogue.value?.close?.();
  ouvert.value = false;
}

function surFermeture() {
  ouvert.value = false;
}

function choisirElement(elementId) {
  selection.value = elementId == null ? null : String(elementId);
}

onMounted(() => {
  if (demonstrationDemandee(globalThis.location?.search))
    return activerDemo();
  if (!adresse.value) return;
  // A configured bridge is read once at start: the launcher can then say whether
  // the model is readable before anyone opens the dialog.
  lire();
});

onBeforeUnmount(() => {
  dialogue.value?.close?.();
});
</script>

<template>
  <button
    type="button"
    class="revit-lanceur"
    :aria-expanded="ouvert"
    aria-haspopup="dialog"
    data-revit-lanceur
    @click="ouvrir"
  >
    <span class="material-symbols-outlined" aria-hidden="true">view_in_ar</span>
    <span class="revit-lanceur__mot">{{ t('3D Revit') }}</span>
    <span v-if="primitives.length" class="revit-lanceur__compte">{{ primitives.length }}</span>
  </button>

  <dialog
    ref="dialogue"
    class="revit-dialogue"
    aria-labelledby="revit-titre"
    data-revit-dialogue
    @close="surFermeture"
  >
    <header class="revit-dialogue__entete">
      <div class="revit-dialogue__titres">
        <h2 id="revit-titre">{{ t('Maquette Revit — rendu 3D') }}</h2>
        <p class="revit-dialogue__sous">
          {{ t('Volumes publiés par le pont MCP. Aucune coordonnée, élévation ou dimension n’est inventée : ce qui manque reste absent et la scène le dit.') }}
        </p>
      </div>
      <button
        type="button"
        class="revit-dialogue__fermer"
        :aria-label="t('Fermer')"
        data-revit-fermer
        @click="fermer"
      >
        <span class="material-symbols-outlined" aria-hidden="true">close</span>
      </button>
    </header>

    <form class="revit-pont" @submit.prevent="lire">
      <label class="revit-pont__champ">
        <span>{{ t('Adresse du pont Revit (MCP)') }}</span>
        <input
          v-model="adresse"
          type="url"
          inputmode="url"
          spellcheck="false"
          placeholder="http://127.0.0.1:4191/mcp"
          translate="no"
          data-revit-adresse
        />
      </label>
      <button type="submit" class="revit-pont__lire" :disabled="chargement" data-revit-lire>
        {{ chargement ? 'Lecture…' : 'Lire le pont' }}
      </button>
    </form>

    <p class="revit-statut" :data-ton="statut.ton" role="status" data-revit-statut>
      {{ statut.texte }}
    </p>

    <p v-if="demo" class="revit-demo" role="note" data-revit-demo>
      <span class="material-symbols-outlined" aria-hidden="true">view_in_ar</span>
      {{ t('Maquette de démonstration — géométrie synthétique du fixture, pas un modèle Revit réel. Aucun pont n’est lu.') }}
    </p>

    <button
      v-if="!demo && !chargement && !primitives.length"
      type="button"
      class="revit-demo__bouton"
      data-revit-demo-bouton
      @click="activerDemo"
    >
      {{ t('Voir la maquette de démonstration') }}
    </button>

    <div class="revit-dialogue__corps">
      <aside class="revit-liste" :aria-label="t('Éléments du modèle')">
        <label class="revit-liste__recherche">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input
            v-model="recherche"
            type="search"
            :placeholder="t('Filtrer les éléments')"
            spellcheck="false"
            data-revit-recherche
          />
        </label>

        <p v-if="!elementsAffiches.length" class="revit-liste__vide" data-revit-liste-vide>
          {{ t('Aucun élément publié pour ce niveau.') }}
        </p>
        <ul v-else class="revit-liste__rangees">
          <li v-for="element in elementsAffiches" :key="element.elementId">
            <button
              type="button"
              class="revit-liste__rangee"
              :class="{
                'revit-liste__rangee--active': selection === element.elementId,
                'revit-liste__rangee--sans': !element.dessine,
              }"
              :data-revit-element="element.elementId"
              @click="choisirElement(selection === element.elementId ? null : element.elementId)"
            >
              <span class="revit-liste__id">{{ element.elementId }}</span>
              <span class="revit-liste__texte">
                <b>{{ element.categorie || 'Catégorie non publiée' }}</b>
                <small>
                  {{ [element.famille, element.type].filter(Boolean).join(' · ') || '—' }}
                </small>
              </span>
              <span class="revit-liste__etat">{{
                element.dessine ? 'étendue' : 'sans étendue'
              }}</span>
            </button>
          </li>
        </ul>
      </aside>

      <div class="revit-scene-colonne">
        <RevitLevelStrip
          :niveaux="niveaux"
          :comptes="comptes"
          :model-value="niveau"
          @update:model-value="niveau = $event"
        />
        <RevitScene
          :primitives="primitivesAffichees"
          :niveaux="niveaux"
          :motif="motif"
          :ignorees="ignorees"
          :selection="selection"
          @selection="choisirElement"
        />
        <p class="revit-emprise" v-if="emprise" data-revit-emprise>
          {{ t('Emprise publiée {emprise} · cadre local, aucun géoréférencement déclaré.', { emprise }) }}
        </p>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.revit-lanceur {
  position: fixed;
  /* Au-dessus de la ligne de crédit obligatoire (posée à ~90px du bas) : à
     84px le lanceur peignait sur « Powered by Esri / Data attribution ».
     134px laisse 8px entre le lanceur (bas à 766px) et la mention (haut à
     774px) ; à 126px les deux bords se touchaient. */
  inset-block-end: calc(env(safe-area-inset-bottom, 0px) + 134px);
  inset-inline-start: var(--space-3);
  z-index: 60;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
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

.revit-lanceur:hover {
  background: var(--surface-fill-hover);
}

.revit-lanceur__compte {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--accent-fill);
  color: var(--text-on-accent);
  font-variant-numeric: tabular-nums;
}

/* Un <dialog> fermé ne peint pas. `display: flex` ci-dessous est une règle
   d'auteur : elle bat le `display: none` du navigateur pour un dialogue sans
   `open`, et le cadre 1180px restait peint sur l'application (mesuré 358×776). */
.revit-dialogue:not([open]) {
  display: none;
}

.revit-dialogue {
  /* `margin: auto` is what centres a modal <dialog>; the page reset removes it,
     which pinned this sheet to the top-left. Restored, and the frame is capped
     to the viewport: the body scrolls, never the page behind it. */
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

.revit-dialogue::backdrop {
  background: var(--surface-scrim);
  backdrop-filter: blur(6px);
}

.revit-dialogue__entete {
  flex: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  min-width: 0;
  padding-block-end: var(--space-3);
  border-block-end: 1px solid var(--hairline);
}

.revit-dialogue__titres {
  min-width: 0;
}

.revit-dialogue__titres h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  letter-spacing: 0.01em;
}

.revit-dialogue__sous {
  margin: 4px 0 0;
  max-width: 70ch;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-muted);
}

.revit-dialogue__fermer {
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

.revit-pont {
  flex: none;
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--space-2);
  min-width: 0;
}

.revit-pont__champ {
  display: flex;
  flex: 1 1 18rem;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  font-size: 11px;
  color: var(--text-muted);
}

.revit-pont__champ input {
  width: 100%;
  min-width: 0;
  min-height: 34px;
  padding: 0 10px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-control);
  background: var(--surface-fill);
  color: var(--text-body);
  font: inherit;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.revit-pont__lire {
  min-height: 34px;
  padding: 0 14px;
  border: 1px solid var(--accent-fill);
  border-radius: var(--radius-control);
  background: var(--accent-fill);
  color: var(--text-on-accent);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.revit-pont__lire[disabled] {
  opacity: 0.6;
  cursor: progress;
}

.revit-statut {
  margin: var(--space-2) 0 0;
  padding: 6px 10px;
  border-radius: var(--radius-control);
  background: var(--surface-fill);
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--text-muted);
  overflow-wrap: anywhere;
}

.revit-statut[data-ton='ok'] {
  color: var(--state-success);
}

.revit-demo {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: var(--space-2) 0 0;
  padding: 6px 10px;
  border: 1px dashed var(--hairline-strong);
  border-radius: var(--radius-control);
  background: var(--surface-fill);
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.revit-demo__bouton {
  margin-block-start: var(--space-2);
  min-height: 34px;
  padding: 0 14px;
  border: 1px solid var(--hairline-strong);
  border-radius: var(--radius-pill);
  background: var(--surface-fill);
  color: var(--text-body);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.revit-demo__bouton:hover {
  background: var(--surface-fill-hover);
}

.revit-statut[data-ton='erreur'] {
  color: var(--state-danger);
}

.revit-dialogue__corps {
  display: grid;
  grid-template-columns: minmax(13rem, 20rem) minmax(0, 1fr);
  gap: var(--space-3);
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  /* Start, not stretch: a stretched single-column stack opened a screen-tall
     hole between the element list and the scene. The body scrolls instead. */
  align-content: start;
  overflow: auto;
  overscroll-behavior: contain;
}

.revit-liste {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  min-height: 0;
}

.revit-liste__recherche {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  min-height: 32px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-control);
  background: var(--surface-fill);
  color: var(--text-faint);
}

.revit-liste__recherche input {
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--text-body);
  font: inherit;
  font-size: 12px;
  outline: none;
}

.revit-liste__rangees {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow: auto;
  max-height: min(48dvh, 26rem);
}

.revit-liste__vide {
  margin: 0;
  padding: var(--space-3);
  border: 1px dashed var(--hairline);
  border-radius: var(--radius-control);
  font-size: 11.5px;
  color: var(--text-faint);
  text-align: center;
}

.revit-liste__rangee {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: var(--radius-row);
  background: transparent;
  color: var(--text-body);
  font: inherit;
  text-align: start;
  cursor: pointer;
}

.revit-liste__rangee:hover {
  background: var(--surface-fill-hover);
}

.revit-liste__rangee--active {
  border-color: var(--accent-fill);
  background: var(--surface-fill);
}

.revit-liste__rangee--sans {
  color: var(--text-muted);
}

.revit-liste__id {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-faint);
}

.revit-liste__texte {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.revit-liste__texte b {
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.revit-liste__texte small {
  font-size: 10.5px;
  color: var(--text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.revit-liste__etat {
  font-size: 9.5px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-faint);
  white-space: nowrap;
}

.revit-scene-colonne {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.revit-emprise {
  margin: 0;
  font-size: 11px;
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
}

/* Chrome, jamais contenu : sur un téléphone le lanceur flottait au-dessus des
   panneaux et de la barre de commandes. La règle d'état `body.mobile-shell`
   vit dans `styles/responsive.css` : ce harnais de build compile
   `:global(body.mobile-shell) .revit-lanceur` en `body.mobile-shell` seul, ce
   qui masquait la page entière. Une règle globale n'appartient pas à un SFC. */
@media (max-width: 720px) {
  .revit-lanceur {
    display: none;
  }
}

@media (max-width: 700px) {
  .revit-dialogue {
    width: 100%;
    max-width: 100%;
    max-height: 100dvh;
    height: 100dvh;
    margin: 0;
    border-radius: 0;
    padding: var(--space-3);
  }

  .revit-dialogue__corps {
    grid-template-columns: minmax(0, 1fr);
  }

  .revit-liste__rangees {
    max-height: 12rem;
  }

  .revit-pont__lire {
    width: 100%;
  }

  .revit-lanceur__mot {
    display: none;
  }
}
</style>
