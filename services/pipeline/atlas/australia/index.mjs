/**
 * Les couches australiennes de l'atlas — une couche par fichier.
 *
 * Chaque module porte une seule source et sa fiche de lecture. Ce barillet ne
 * fait que les nommer dans l'ordre de lecture ; il n'ajoute aucune logique.
 */

import { LAYER as catchments } from './catchments.mjs';
import { LAYER as cities } from './cities.mjs';
import { LAYER as mines } from './mines.mjs';
import { LAYER as states } from './states.mjs';

export const AUSTRALIA_SOURCE_LAYERS = Object.freeze([
  states,
  cities,
  mines,
  catchments,
]);
