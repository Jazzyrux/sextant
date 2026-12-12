/**
 * Les fiches AU prêtes pour la carte : un point dérivé par couche, aucune
 * coordonnée inventée. Ce module ne lit pas le réseau : la chaîne AU a mesuré
 * les sources le 2026-12-09, et une fiche sans mesure datée n'existe pas ici.
 */
import {
  AU_LAYER_SPECS,
  auLayerFiche,
  auLayerPoint,
} from './policy.js';

/** Une fiche complète, point dérivé compris. */
export function auRecord(spec) {
  return Object.freeze({
    ...auLayerFiche(spec),
    ...auLayerPoint(spec),
  });
}

/** Toutes les fiches, dans l'ordre du panneau. */
export function buildAuRecords() {
  return AU_LAYER_SPECS.map(auRecord);
}

/** Une fiche par id de couche, ou null. */
export function auRecordFor(layerId) {
  const spec = AU_LAYER_SPECS.find((entry) => entry.id === layerId);
  return spec ? auRecord(spec) : null;
}
