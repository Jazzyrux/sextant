/**
 * Les couches françaises de l'atlas — une couche par fichier.
 *
 * Chaque module porte une seule source : sa fiche de lecture (URL, licence,
 * colonnes) et son lecteur quand la source n'est pas un fichier GeoJSON. Ce
 * barillet ne fait que les nommer dans l'ordre de lecture ; il n'ajoute aucune
 * logique.
 */

import { LAYER as ban } from './ban.mjs';
import { LAYER as dvf } from './dvf.mjs';
import { LAYER as cadastre } from './cadastre.mjs';
import { LAYER as georisques } from './georisques.mjs';
import { LAYER as gtfsrt } from './gtfsrt.mjs';

export const FRANCE_SOURCE_LAYERS = Object.freeze([
  ban,
  dvf,
  cadastre,
  georisques,
  gtfsrt,
]);
