/**
 * Le catalogue des sources : recherche, filtres, ordre, fenêtre virtualisée,
 * clavier, sélection et aperçu.
 *
 * La liste est virtuelle (34 px par ligne) parce que le catalogue en compte
 * plus de 13 000 : seules les lignes de la fenêtre existent, et le clavier
 * déplace la fenêtre pour que la ligne active soit toujours montée.
 */
import { computed, ref, watch } from 'vue';
import {
  LIVE_SOURCE_COUNT,
  LIVE_SOURCES,
  searchLiveSources,
} from '../../../live/registry.mjs';
import { fetchOsem } from '../../../live/adapters.mjs';
import {
  filterLiveSources,
  liveFamilyCounts,
  liveProtocolCounts,
  liveSourceCard,
} from '../../../live/presentation.mjs';
import {
  LIVE_SOURCE_SORTS,
  layerIdOfSource,
  liveSourceFilterState,
  nextSourceIndex,
  readableFeedError,
  readSourceSort,
  sortLiveSources,
  sourceKeyAction,
  sourceRowDomId,
  writeSourceSort,
} from '../../liveSourcesPanel/queryState.js';
import { translateFeedError } from '../../statusText.js';
import { couchesDessinees, lignesCouches } from './couches.js';
import { gestionnaire } from './contexte.js';
import { avancer } from './horloge.js';
import { serveurAbsent } from './serveur.js';

const LIMITE_RECHERCHE = LIVE_SOURCE_COUNT;
export const HAUTEUR_LIGNE = 34;
export const LIGNES_VISIBLES = 20;
export const MARGE_LIGNES = 6;

export const recherche = ref('');
export const filtreFamilleSources = ref('');
export const filtreProtocole = ref('');
export const seulementDessinees = ref(false);
export const defilement = ref(0);

export const optionsFamilles = computed(() => liveFamilyCounts(LIVE_SOURCES));
export const optionsProtocoles = computed(() =>
  liveProtocolCounts(LIVE_SOURCES),
);

// Préférence de lecture, mémorisée sur l'appareil seulement. Le panneau s'ouvre
// dans l'ordre du catalogue, qui est aussi l'ordre de pertinence de la recherche.
export const modeTri = ref(readSourceSort(globalThis.localStorage));
watch(modeTri, (value) => writeSourceSort(globalThis.localStorage, value));

export const ordresTriage = LIVE_SOURCE_SORTS;

const fraicheurCouches = computed(
  () =>
    new Map(
      lignesCouches.value.map((row) => [row.id, Number(row.lastUpdate) || 0]),
    ),
);

export const resultats = computed(() =>
  sortLiveSources(
    filterLiveSources(
      searchLiveSources(recherche.value, { limit: LIMITE_RECHERCHE }),
      {
        family: filtreFamilleSources.value,
        protocol: filtreProtocole.value,
        drawingOnly: seulementDessinees.value,
        drawnLayers: couchesDessinees.value,
      },
    ),
    modeTri.value,
    { freshness: fraicheurCouches.value },
  ),
);

// Le compteur de la barre et son contrôle d'effacement lisent un seul résumé :
// le bouton apparaît exactement quand un filtre réduit la liste, et dit combien.
export const etatFiltres = computed(() =>
  liveSourceFilterState({
    query: recherche.value,
    family: filtreFamilleSources.value,
    protocol: filtreProtocole.value,
    drawingOnly: seulementDessinees.value,
  }),
);

export const coucheParId = computed(
  () => new Map(lignesCouches.value.map((row) => [row.id, row])),
);

/**
 * La dernière erreur de collecte d'une source, en une ligne lisible. Un hôte
 * qui ne sert que le client répond 503 sur chaque couche ; le dire sur 13 847
 * lignes est du bruit, donc les lignes restent propres et le panneau explique
 * la situation une fois.
 */
export function erreurLigne(entry) {
  const texte = coucheParId.value.get(layerIdOfSource(entry))?.error || '';
  if (!texte || serveurAbsent.value) return '';
  return erreurLisible(texte);
}

/** Une ligne d'erreur : traduite quand elle est connue, jamais une URL brute. */
export function erreurLisible(texte) {
  return readableFeedError(translateFeedError(texte));
}

/* ------------------------------------------------------ fenêtre visible */

export const debut = computed(() =>
  Math.max(0, Math.floor(defilement.value / HAUTEUR_LIGNE) - MARGE_LIGNES),
);

export const lignesVisibles = computed(() => {
  const from = debut.value;
  const to = Math.min(
    resultats.value.length,
    from + LIGNES_VISIBLES + MARGE_LIGNES * 2,
  );
  return resultats.value.slice(from, to).map((entry, index) => ({
    entry,
    index: from + index,
    top: (from + index) * HAUTEUR_LIGNE,
  }));
});

export function surDefilement(event) {
  defilement.value = event.currentTarget.scrollTop;
}

/* -------------------------------------------------------------- clavier */

export const ligneActive = ref(-1);
export const fenetreListe = ref(null);

/** La liste attache son élément par une ref-fonction : aucun ref de template
 * ne dépend d'un état importé. */
export function attacherFenetre(element) {
  fenetreListe.value = element || null;
}

/**
 * La ligne que la liste pointe. La virtualisation ne garde qu'une fenêtre
 * montée : l'attribut est alors absent plutôt que de pointer sur rien.
 */
export const descendantActif = computed(() => {
  const index = ligneActive.value;
  if (index < 0 || index >= resultats.value.length) return undefined;
  const from = debut.value;
  if (index < from || index >= from + LIGNES_VISIBLES + MARGE_LIGNES * 2)
    return undefined;
  return sourceRowDomId(resultats.value[index].id);
});

/** Déplacer la fenêtre juste assez pour que la ligne active soit montée. */
export function revelerLigne(index) {
  const element = fenetreListe.value;
  if (!element) return;
  const top = index * HAUTEUR_LIGNE;
  const bottom = top + HAUTEUR_LIGNE;
  const visibleTop = element.scrollTop;
  const visibleBottom = visibleTop + (element.clientHeight || 0);
  if (top < visibleTop) element.scrollTop = top;
  else if (bottom > visibleBottom)
    element.scrollTop = bottom - (element.clientHeight || 0);
  defilement.value = element.scrollTop;
}

export function surToucheListe(event, ouvrir) {
  const action = sourceKeyAction(event.key);
  if (!action) return;
  if (action === 'exit') {
    event.preventDefault?.();
    ligneActive.value = -1;
    fenetreListe.value?.blur?.();
    return;
  }
  if (action === 'activate') {
    const entry = resultats.value[ligneActive.value];
    if (!entry) return;
    event.preventDefault?.();
    ouvrir(entry);
    return;
  }
  const next = nextSourceIndex(
    event.key,
    ligneActive.value,
    resultats.value.length,
  );
  if (next === null) return;
  event.preventDefault?.();
  ligneActive.value = next;
  revelerLigne(next);
}

// Une nouvelle recherche, un filtre ou un ordre est une nouvelle liste : la
// ligne active pointerait sur une autre source, la liste l'oublie et repart du
// haut.
watch(
  [
    recherche,
    filtreFamilleSources,
    filtreProtocole,
    seulementDessinees,
    modeTri,
  ],
  () => {
    ligneActive.value = -1;
    defilement.value = 0;
    if (fenetreListe.value) fenetreListe.value.scrollTop = 0;
  },
);

export function reinitialiserRecherche() {
  recherche.value = '';
  filtreFamilleSources.value = '';
  filtreProtocole.value = '';
  seulementDessinees.value = false;
  defilement.value = 0;
}

/* ---------------------------------------------------- sélection et fiche */

export const selection = ref(null);
export const etatApercu = ref('idle');
export const apercu = ref(null);
export const echec = ref('');

export const fiche = computed(() =>
  selection.value ? liveSourceCard(selection.value) : null,
);

export const coucheSelectionnee = computed(() => {
  const id = fiche.value?.layerId;
  if (!id) return null;
  return lignesCouches.value.find((row) => row.id === id) || null;
});

export async function selectionner(entry) {
  selection.value = entry;
  echec.value = '';
  apercu.value = null;
  if (entry.protocol !== 'osem') {
    etatApercu.value = 'identity';
    return;
  }
  if (serveurAbsent.value) {
    // Demander à un hôte qui ne sert que le client ne peut qu'échouer.
    etatApercu.value = 'server';
    return;
  }
  etatApercu.value = 'loading';
  try {
    const snapshot = await fetchOsem(entry.url, {
      fetchImpl: globalThis.fetch,
    });
    const feature = snapshot.features?.[0];
    apercu.value = feature
      ? { lat: feature.lat, lon: feature.lon, props: feature.props }
      : null;
    etatApercu.value = apercu.value ? 'ready' : 'empty';
  } catch (error) {
    echec.value = String(error?.message || error);
    etatApercu.value = 'error';
  }
}

export async function activerCouche(id) {
  const dataManager = gestionnaire();
  const live = dataManager?.layers?.get?.(id);
  if (!live || live.enabled) return;
  try {
    await dataManager.setEnabled(id, true, { origin: 'user' });
  } catch {
    // Un flux injoignable reste éteint ; la ligne rapporte sa propre erreur.
  }
}

export async function volerVersSelection() {
  const id = fiche.value?.layerId;
  if (!id) return;
  await activerCouche(id);
  const active = globalThis.window?.__godsEyeView?.viewer;
  const dataSource = active?.dataSources?.getByName?.(id)?.[0];
  if (dataSource) active.flyTo(dataSource, { duration: 1.4 });
  avancer();
}

export async function basculerCoucheSelectionnee() {
  const id = fiche.value?.layerId;
  const live = gestionnaire()?.layers?.get?.(id);
  if (!id || !live) return;
  try {
    await gestionnaire().setEnabled(id, !live.enabled, { origin: 'user' });
  } catch {
    // Même contrat que l'interrupteur de ligne : le gestionnaire rapporte.
  }
  avancer();
}
