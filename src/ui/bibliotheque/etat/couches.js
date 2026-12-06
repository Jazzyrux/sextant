/**
 * Les couches live : lignes, filtres, chaleur, fiches.
 *
 * C'est un magasin de module : un seul état pour tout le panneau, lu par
 * plusieurs composants. Il ne dessine rien lui-même — les écritures passent
 * toutes par le gestionnaire (`setEnabled`, `setLayerParams`), qui reste la
 * seule autorité sur ce que le globe montre.
 *
 * Une règle tenue ici : un filtre ne désactive rien. Il masque la source de
 * données d'une couche (`setFilterHidden`), en gardant `enabled`, ses paramètres
 * et son instantané — une capture prise sous filtre écrit les mêmes couches
 * qu'une capture sans filtre.
 */
import { computed, ref, watch } from 'vue';
import { LIVE_SOURCE_COUNT } from '../../../live/registry.mjs';
import {
  LIVE_LAYER_ENTRIES,
  LIVE_LAYER_IDS,
} from '../../../layers/liveSources/index.js';
import {
  formatLiveCount,
  liveAgeText,
  liveFamilyFreshness,
  liveHeatMeasures,
  liveLayerCard,
  liveLayerFilterView,
  liveLayerRow,
  liveDisplayModeLabel,
} from '../../../live/presentation.mjs';
import { gestionnaire } from './contexte.js';
import { tick } from './horloge.js';

/* ------------------------------------------------------------- lignes */

export const lignesCouches = computed(() => {
  // Relire le gestionnaire à chaque battement : compteurs, âges et modes ont la
  // même forme pour les 42 couches, qu'une couche soit un flux unique ou un
  // groupe mondial qui interroge des centaines de membres.
  tick.value;
  const dataManager = gestionnaire();
  return LIVE_LAYER_ENTRIES.map((entry) => {
    const live = dataManager?.layers?.get?.(entry.id);
    // Lire le module d'abord : l'instantané mis en cache par le gestionnaire est
    // rafraîchi à la cadence de la couche, et un changement de représentation
    // doit apparaître dans la même image que le clic.
    const stats = live?.module?.getStats?.() || live?.stats || {};
    return {
      ...liveLayerRow(entry, stats),
      family: entry.family,
      enabled: live?.enabled === true,
      lastUpdate: Number(stats.lastUpdate) || 0,
      age: liveAgeText(stats.lastUpdate),
    };
  });
});

export const couchesDessinees = computed(
  () =>
    new Set(
      lignesCouches.value.filter((row) => row.count > 0).map((row) => row.id),
    ),
);

export const chaleurActive = computed(() =>
  lignesCouches.value.some((row) => row.mode === 'heat'),
);

export const mesuresChaleur = computed(() =>
  liveHeatMeasures(lignesCouches.value),
);
export const mesuresCouches = computed(() =>
  liveHeatMeasures(lignesCouches.value),
);
export const mesureChaleur = ref('');
// Second champ d'un croisement bivarié ; '' garde la mesure seule.
export const mesureChaleurB = ref('');
export const optionsMesureB = computed(() =>
  mesuresChaleur.value.filter((entry) => entry.key !== mesureChaleur.value),
);

// Une session restaurée (rechargement ou lien partagé) porte le croisement sur
// les modules de couche, pas dans ces refs : l'adopter une fois, pour que les
// deux sélecteurs et la légende décrivent la carte réellement dessinée. Ensuite
// le choix de l'utilisateur possède les refs, y compris le retour au mono-mesure.
const paireHydratee = ref(false);
watch(
  lignesCouches,
  (rows) => {
    if (paireHydratee.value) return;
    const restaure = rows.find((row) => row.enabled && row.measureB);
    if (!restaure) return;
    mesureChaleur.value = restaure.measure;
    mesureChaleurB.value = restaure.measureB;
    paireHydratee.value = true;
  },
  { immediate: true },
);

/* ------------------------------------------------------------ filtres */

export const filtreMode = ref('');
export const filtreMesure = ref('');
export const filtreFamille = ref('');

export const vueFiltre = computed(() =>
  liveLayerFilterView(
    lignesCouches.value,
    {
      mode: filtreMode.value,
      measure: filtreMesure.value,
      family: filtreFamille.value,
    },
    {
      sources: LIVE_SOURCE_COUNT,
      measure: mesureChaleur.value,
      measureB: mesureChaleurB.value,
    },
  ),
);

export const filtreActif = computed(() => vueFiltre.value.active);
export const lignesFiltrees = computed(() => vueFiltre.value.rows);
export const couchesMasquees = computed(() => vueFiltre.value.hiddenIds.length);
export const compteurs = computed(() => vueFiltre.value.counters);
export const legende = computed(() => vueFiltre.value.legend);
export const fraicheurFamilles = computed(() =>
  liveFamilyFreshness(lignesFiltrees.value),
);

export const optionsMesure = computed(() =>
  liveHeatMeasures(lignesCouches.value),
);

export const optionsFamille = computed(() => {
  const counts = new Map();
  for (const row of lignesCouches.value) {
    if (!row.family) continue;
    counts.set(row.family, (counts.get(row.family) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([family, count]) => ({ family, count }))
    .sort(
      (left, right) =>
        right.count - left.count || left.family.localeCompare(right.family),
    );
});

// Les fiches suivent l'état des couches, jamais la vue : masquer une couche par
// le filtre marque sa fiche au lieu de la retirer, pour que la distribution
// qu'elle montre ne change pas quand le filtre change.
export const fiches = computed(() => {
  const hidden = new Set(vueFiltre.value.hiddenIds);
  return lignesCouches.value
    .filter((row) => row.enabled)
    .map((row) => ({ ...liveLayerCard(row), hidden: hidden.has(row.id) }));
});

/* --------------------------------------------------- focus histogramme */

// Une barre d'histogramme focalisée à la fois, relue dans la ligne d'échelle de
// sa fiche : la barre expose les bornes et le compte exacts dont elle est née.
export const focusBin = ref(null);

export function libelleBin(bin) {
  return `${bin.fromText} → ${bin.toText} : ${bin.count} valeurs`;
}

export function focaliserBin(id, index) {
  focusBin.value = { id, index };
}

export function defocaliserBin(id, index) {
  const focused = focusBin.value;
  if (focused && focused.id === id && focused.index === index)
    focusBin.value = null;
}

export function binActif(card, index) {
  const focused = focusBin.value;
  return Boolean(focused && focused.id === card.id && focused.index === index);
}

export function binFocalise(card) {
  const focused = focusBin.value;
  if (!focused || focused.id !== card.id) return null;
  return card.histogram?.bins?.[focused.index] || null;
}

// La grille de densité se lit case par case : survol, focus ou appui épingle
// une paire de classes et son compte, pour qu'une matrice 6×6 reste lisible
// sans étiqueter les 36 carrés.
export const focusDensite = ref(null);
export const densiteActive = computed(() => {
  const densite = legende.value.bivariate?.density;
  if (!densite || focusDensite.value === null) return null;
  return densite.cells[focusDensite.value] || null;
});

export function focaliserDensite(index) {
  focusDensite.value = index;
}

export function defocaliserDensite(index) {
  if (focusDensite.value === index) focusDensite.value = null;
}

export const nombreMesures = computed(() => legende.value.measures.length);

/* ------------------------------------------------------------ écritures */

/**
 * Masquer ou montrer la source de données d'une couche, sans appel au
 * gestionnaire : `enabled`, la voie des paramètres et l'instantané restent tels
 * quels.
 */
export function appliquerFiltre() {
  const dataManager = gestionnaire();
  if (!dataManager) return;
  const actif = filtreActif.value;
  const correspondantes = new Set(lignesFiltrees.value.map((row) => row.id));
  for (const row of lignesCouches.value) {
    const module = dataManager.layers?.get?.(row.id)?.module;
    module?.setFilterHidden?.(actif && !correspondantes.has(row.id));
  }
  tick.value += 1;
}

// Une scène chargée ou un contrôle peut changer la représentation ou la mesure
// d'une couche pendant qu'un filtre est actif ; réévaluer la vue alors. La
// signature ignore les battements de filtre, donc pas de boucle.
const signatureCouches = computed(() =>
  lignesCouches.value
    .map(
      (row) =>
        `${row.id}:${row.enabled ? 1 : 0}:${row.mode}:${row.measure}:${row.measureB}`,
    )
    .join('|'),
);
watch(signatureCouches, () => {
  if (filtreActif.value) appliquerFiltre();
});

export function reinitialiserFiltre() {
  filtreMode.value = '';
  filtreMesure.value = '';
  filtreFamille.value = '';
  appliquerFiltre();
}

export async function basculerCouche(row) {
  const dataManager = gestionnaire();
  if (!dataManager) return;
  try {
    await dataManager.setEnabled(row.id, !row.enabled, { origin: 'user' });
  } catch {
    // La ligne garde son état précédent quand la transition échoue.
  }
  tick.value += 1;
}

/**
 * Un seul chemin d'écriture pour la représentation : le contrôle de ligne, le
 * contrôle global et un lien restauré passent tous par la voie des paramètres
 * du gestionnaire, qui relaie au module et enregistre l'intention dans l'état
 * de couche — un rechargement et un lien partagé ramènent la même mesure.
 */
export function definirAffichage(id, params, { refilter = true } = {}) {
  const applique = gestionnaire()?.setLayerParams?.(id, params, {
    origin: 'user',
  });
  tick.value += 1;
  if (refilter && filtreActif.value) appliquerFiltre();
  return applique !== false;
}

export function basculerModeCouche(row) {
  definirAffichage(row.id, {
    displayMode: row.mode === 'heat' ? 'points' : 'heat',
  });
}

export function basculerModeFiche(card) {
  definirAffichage(card.id, {
    displayMode: card.mode === 'heat' ? 'points' : 'heat',
  });
}

export function definirMesureCouche(row, key) {
  definirAffichage(row.id, { heatMeasure: typeof key === 'string' ? key : '' });
}

export function definirMesureFiche(card, key) {
  definirAffichage(card.id, {
    heatMeasure: typeof key === 'string' ? key : '',
  });
}

export function definirModeGlobal(mode) {
  for (const id of LIVE_LAYER_IDS)
    definirAffichage(id, { displayMode: mode }, { refilter: false });
  if (filtreActif.value) appliquerFiltre();
}

/**
 * Une mesure n'existe que tant qu'une couche en chaleur la publie. Quand cette
 * couche s'éteint, le contrôle revient à la densité au lieu de garder une
 * valeur qu'aucune option n'offre.
 */
watch(mesuresChaleur, (list) => {
  if (
    mesureChaleur.value &&
    !list.some((entry) => entry.key === mesureChaleur.value)
  )
    mesureChaleur.value = '';
  if (
    mesureChaleurB.value &&
    (mesureChaleurB.value === mesureChaleur.value ||
      !list.some((entry) => entry.key === mesureChaleurB.value))
  )
    mesureChaleurB.value = '';
});

/**
 * Peindre toutes les couches avec la paire choisie. '' sur le second champ garde
 * le rendu mono-mesure ; la couche refuse elle-même une paire qu'elle ne peut
 * pas publier, donc le globe ne montre jamais un croisement inventé.
 */
export function appliquerPaire() {
  paireHydratee.value = true;
  if (mesureChaleurB.value && mesureChaleurB.value === mesureChaleur.value)
    mesureChaleurB.value = '';
  for (const id of LIVE_LAYER_IDS)
    definirAffichage(
      id,
      { heatMeasure: mesureChaleur.value, heatMeasureB: mesureChaleurB.value },
      { refilter: false },
    );
  if (filtreActif.value) appliquerFiltre();
}

/* -------------------------------------------------- toutes les couches */

export const toutAffiche = ref(false);
export const couchesActives = ref(0);
export const couchesEnAttente = ref(0);
// Une vue d'ensemble avec toutes les couches actives interroge 42 flux d'un
// coup. Le premier chargement remplit chaque couche, mais le rafraîchissement
// périodique est ralenti tant que la vue est ouverte ; masquer restaure la
// cadence du catalogue de chaque couche avant la prochaine activation.
const RAFRAICHISSEMENT_VUE_MS = 300_000;
const cadencesSauvees = new Map();

function idsCouchesLive() {
  const dataManager = gestionnaire();
  if (!dataManager?.layers) return [];
  return LIVE_LAYER_IDS.filter((id) => dataManager.layers.has(id));
}

function compterActives() {
  const dataManager = gestionnaire();
  if (!dataManager?.layers) return 0;
  return idsCouchesLive().filter((id) => dataManager.layers.get(id)?.enabled)
    .length;
}

export function basculerTout() {
  const dataManager = gestionnaire();
  if (!dataManager) return;
  const suivant = !toutAffiche.value;
  const ids = idsCouchesLive();
  toutAffiche.value = suivant;
  couchesEnAttente.value = ids.length;
  couchesActives.value = compterActives();
  let curseur = 0;
  const battement = setInterval(() => {
    couchesActives.value = compterActives();
  }, 600);
  const ouvrier = async () => {
    while (curseur < ids.length) {
      const id = ids[curseur];
      curseur += 1;
      const module = dataManager.layers.get(id)?.module;
      try {
        if (suivant && module) {
          if (!cadencesSauvees.has(id))
            cadencesSauvees.set(id, module.refreshInterval);
          module.refreshInterval = RAFRAICHISSEMENT_VUE_MS;
        }
        await dataManager.setEnabled(id, suivant, { origin: 'user' });
      } catch {
        // Un flux injoignable ne doit pas arrêter le balayage des autres.
      } finally {
        if (!suivant && module && cadencesSauvees.has(id)) {
          module.refreshInterval = cadencesSauvees.get(id);
          cadencesSauvees.delete(id);
        }
        couchesEnAttente.value = Math.max(0, couchesEnAttente.value - 1);
      }
    }
  };
  Promise.all(Array.from({ length: 4 }, ouvrier)).finally(() => {
    clearInterval(battement);
    couchesEnAttente.value = 0;
    couchesActives.value = compterActives();
    tick.value += 1;
  });
}

/** Les compteurs du pied de liste, dits sans recalcul local. */
export const piedCouches = computed(() => ({
  actives: compteurs.value.active,
  total: compteurs.value.layers,
  points: compteurs.value.points,
  familles: compteurs.value.families,
}));

export const libelleMode = liveDisplayModeLabel;
export const formaterNombre = formatLiveCount;
