/**
 * Le bloc plurivarié : croisement de champs, prévision et rétro-test sur les
 * séries déjà chargées par les couches actives.
 *
 * Rien n'est collecté ici : les points viennent des instantanés des couches, et
 * un résultat n'est affiché que si le moteur en rend un. La prévision
 * automatique est le mode par défaut ; un choix manuel la met en pause pour que
 * le prochain sondage ne remplace pas le croisement de l'opérateur.
 */
import { computed, ref, watch } from 'vue';
import { measureLabel } from '../../../live/render.mjs';
import {
  PLURIVARIATE_MAX_DIMENSIONS,
  backtestField,
  crossDensity,
  forecastField,
  plurivariateFields,
} from '../../../live/plurivariate.mjs';
import { autoForecastScenario } from '../../../live/forecastScenario.mjs';
import { t } from '../../../i18n/index.js';
import { gestionnaire } from './contexte.js';
import { tick } from './horloge.js';

/** Les points chargés des couches actives, historique compris. */
export function pointsCharges() {
  const dataManager = gestionnaire();
  if (!dataManager?.layers) return [];
  const output = [];
  for (const [id, layer] of dataManager.layers) {
    const module = layer?.module;
    const stats = module?.getStats?.();
    if (stats && stats.enabled === false) continue;
    const snapshot = module?.getSnapshot?.();
    if (!Array.isArray(snapshot?.features)) continue;
    for (const feature of snapshot.features)
      output.push({ ...feature, layer: id });
  }
  return output;
}

export const champs = computed(() => {
  tick.value;
  return plurivariateFields(pointsCharges());
});

export const champsSelectionnes = ref([]);
export const champCible = ref('');
export const resultat = ref(null);
export const scenario = ref(null);
export const erreur = ref('');
export const erreurAuto = ref('');
export const occupe = ref(false);
// Automatique par défaut. Un contrôle manuel la met en pause pour que le
// croisement ou le rétro-test de l'opérateur ne soit pas remplacé au sondage
// suivant ; le badge la rétablit.
export const automatique = ref(true);

watch(
  champs,
  (fields) => {
    const valid = champsSelectionnes.value.filter((key) =>
      fields.includes(key),
    );
    if (!valid.length && fields.length) valid.push(...fields.slice(0, 3));
    const unchanged =
      valid.length === champsSelectionnes.value.length &&
      valid.every((key, index) => key === champsSelectionnes.value[index]);
    if (!unchanged) champsSelectionnes.value = valid;
    if (!fields.includes(champCible.value)) champCible.value = valid[0] || '';
  },
  { immediate: true },
);

export function libelleChamp(key) {
  return measureLabel(key);
}

const ABREVIATIONS = Object.freeze({
  temperature: 'Temp.',
  humidity: 'Humid.',
  pressure: 'Press.',
  wind: 'Vent',
  cloud_cover: 'Nuages',
  precipitation: 'Précip.',
});

export function libelleCourt(key) {
  return ABREVIATIONS[key] || libelleChamp(key);
}

export function basculerChamp(key) {
  automatique.value = false;
  const selectedFields = champsSelectionnes.value;
  if (selectedFields.includes(key)) {
    champsSelectionnes.value = selectedFields.filter((entry) => entry !== key);
    if (champCible.value === key)
      champCible.value = champsSelectionnes.value[0] || '';
    return;
  }
  if (selectedFields.length >= PLURIVARIATE_MAX_DIMENSIONS) return;
  champsSelectionnes.value = [...selectedFields, key];
  if (!champCible.value) champCible.value = key;
}

export function definirChampCible(key) {
  automatique.value = false;
  champCible.value = key;
  if (!champsSelectionnes.value.includes(key)) {
    champsSelectionnes.value = [...champsSelectionnes.value, key].slice(
      0,
      PLURIVARIATE_MAX_DIMENSIONS,
    );
  }
}

export function lancer(mode) {
  automatique.value = false;
  scenario.value = null;
  erreurAuto.value = '';
  erreur.value = '';
  if (champsSelectionnes.value.length < 3) {
    erreur.value = 'Sélectionnez au moins 3 champs.';
    return;
  }
  if (!champsSelectionnes.value.includes(champCible.value)) {
    erreur.value = 'Le champ cible doit être sélectionné.';
    return;
  }
  const features = pointsCharges();
  if (!features.length) {
    erreur.value = 'Aucune série chargée : activez une couche live.';
    return;
  }
  occupe.value = true;
  try {
    const fields = champsSelectionnes.value;
    const target = champCible.value;
    if (mode === 'cross') resultat.value = crossDensity(features, fields);
    if (mode === 'forecast')
      resultat.value = forecastField(features, { fields, target, horizon: 6 });
    if (mode === 'backtest')
      resultat.value = backtestField(features, { fields, target });
  } catch (error) {
    resultat.value = null;
    erreur.value = error?.message || String(error);
  } finally {
    occupe.value = false;
  }
}

export const resumeChamps = computed(() => {
  const fields = champs.value;
  if (!fields.length) return 'aucun historique chargé';
  return `${champsSelectionnes.value.length}/${fields.length} champs · ${fields.length} disponibles`;
});

/**
 * Une révision stable des instantanés des couches actives. `tick` relit le
 * gestionnaire, mais la chaîne ne change que quand un sondage change les
 * données : la prévision automatique n'est pas rejouée toutes les 1,5 s sur un
 * instantané identique.
 */
export const revisionPoints = computed(() => {
  tick.value;
  const dataManager = gestionnaire();
  if (!dataManager?.layers) return '';
  const parts = [];
  for (const [id, layer] of dataManager.layers) {
    const module = layer?.module;
    const stats = module?.getStats?.();
    if (stats && stats.enabled === false) continue;
    const features = module?.getSnapshot?.()?.features;
    if (!Array.isArray(features) || !features.length) continue;
    const history = features[0]?.props?.history;
    parts.push(
      `${id}:${features.length}:${stats?.lastUpdate || 0}:${
        history?.currentTime || ''
      }:${history?.currentIndex ?? ''}:${history?.time?.length ?? ''}`,
    );
  }
  return parts.join('|');
});

const cleChamps = computed(() => champs.value.join('|'));

let minuteurAuto = null;

export function planifierAuto(delay = 300) {
  if (minuteurAuto) clearTimeout(minuteurAuto);
  minuteurAuto = setTimeout(() => {
    minuteurAuto = null;
    executerAuto();
  }, delay);
}

/** Rejouer le moteur existant sur les champs que les données rendent utiles. */
export function executerAuto() {
  if (!automatique.value) return;
  const features = pointsCharges();
  if (!features.length) {
    erreurAuto.value = 'Aucune série chargée : activez une couche live.';
    return;
  }
  occupe.value = true;
  try {
    const auto = autoForecastScenario(features, { horizonHours: 6 });
    scenario.value = auto;
    resultat.value = { ...auto.forecast, caption: auto.caption };
    champsSelectionnes.value = [...auto.fields];
    champCible.value = auto.target;
    erreur.value = '';
    erreurAuto.value = '';
  } catch (error) {
    // Garder un résultat utile à l'écran, mais dire pourquoi le
    // rafraîchissement automatique n'a pas pu le remplacer.
    erreurAuto.value = error?.message || String(error);
  } finally {
    occupe.value = false;
  }
}

export function definirAuto(actif) {
  automatique.value = Boolean(actif);
  if (automatique.value) planifierAuto(0);
}

let arreterVeille = null;

/**
 * Démarre la veille des champs, une seule fois.
 *
 * Elle n'est plus posée à l'import du module : un `watch` immédiat y armait un
 * minuteur, donc importer ce store allumait une horloge — l'application se
 * déclarait active sans écran, et un test qui interdit tout minuteur tombait.
 * Le panneau la démarre quand il se monte, et `arreterAuto` la relâche.
 */
export function demarrerAuto() {
  if (arreterVeille) return;
  arreterVeille = watch([cleChamps, revisionPoints], () => {
    if (automatique.value) planifierAuto();
  });
  if (automatique.value) planifierAuto(0);
}

export const metrique = computed(() => {
  const value = resultat.value;
  if (!value) return null;
  if (value.kind === 'cross')
    return {
      kind: 'cross',
      main: value.total,
      caption: t('{fields} champs · {classes} classes comptées', {
        fields: value.dimensions,
        classes: value.cells.length,
      }),
      cells: value.cells,
      projections: value.projections,
    };
  return {
    kind: value.kind,
    main: value.points.length,
    caption: value.caption,
    mae: value.mae,
    rmse: value.rmse,
    points: value.points,
    target: value.target,
    auto: Boolean(scenario.value?.auto),
    confidence: scenario.value?.confidence ?? null,
    validAt: scenario.value?.validAt ?? null,
  };
});

/** Arrêter le minuteur de prévision automatique au démontage. */
export function arreterAuto() {
  arreterVeille?.();
  arreterVeille = null;
  if (minuteurAuto) clearTimeout(minuteurAuto);
  minuteurAuto = null;
}
