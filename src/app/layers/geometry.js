/**
 * Les huit couches linéaires branchées sur le catalogue de l'application.
 *
 * Chacune lit son relevé — `data/layers/<id>.json`, ou la route qui le sert —
 * et le dessine en polylignes. Le fournisseur et la licence sont écrits dans la
 * ligne de source de la couche et dans la fiche de chaque objet.
 *
 * Le manifeste (`geometryManifest.js`) porte les noms et les sources sans
 * Cesium : l'index de recherche des couches le lit, donc ces couches existent
 * dans le panneau. Ce fichier-ci ne fait que les dessiner.
 */
import {
  createGeometryLinesLayer,
  FAMILY_COLORS,
} from '../../layers/worldFeeds/lines.js';
import { GEOMETRY_LINE_LAYERS } from './geometryManifest.js';

export { GEOMETRY_LINE_LAYERS };

/** Construit les huit couches linéaires de l'application. */
export function createApplicationGeometryLines() {
  return GEOMETRY_LINE_LAYERS.map((config) =>
    createGeometryLinesLayer({
      ...config,
      color: FAMILY_COLORS[config.family],
    }),
  );
}
