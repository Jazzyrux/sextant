/**
 * Les sept couches linéaires branchées sur le catalogue de l'application.
 *
 * Chacune lit son relevé — `data/layers/<id>.json`, ou la route qui le sert —
 * et le dessine en polylignes. Le fournisseur et la licence sont écrits dans
 * la ligne de source de la couche et dans la fiche de chaque objet.
 *
 * Le nom de la couche passe par `msg()` : la table des noms
 * (`src/ui/layerNames.js`) le traduit à l'affichage. La ligne de source reste
 * la phrase de la licence, telle que la source l'exige.
 */
import { msg } from '../../i18n/marker.js';
import {
  createGeometryLinesLayer,
  FAMILY_COLORS,
} from '../../layers/worldFeeds/lines.js';

/**
 * Un id de couche, un relevé, une famille. L'ordre est celui du panneau.
 * `entry` nomme le fichier lu quand il diffère de l'id.
 */
export const GEOMETRY_LINE_LAYERS = Object.freeze([
  Object.freeze({
    id: 'lignes-rivers',
    entry: 'rivers',
    label: msg('World rivers'),
    family: 'river',
    icon: 'water_drop',
    source: 'Natural Earth 1:10m rivers — public domain (naturalearthdata.com)',
  }),
  Object.freeze({
    id: 'lignes-lakes',
    entry: 'lakes',
    label: msg('World lakes'),
    family: 'lake',
    icon: 'water_drop',
    source: 'Natural Earth 1:10m lakes — public domain (naturalearthdata.com)',
  }),
  Object.freeze({
    id: 'lignes-canals',
    entry: 'canals',
    label: msg('Canals'),
    family: 'canal',
    icon: 'directions_boat',
    source:
      'OpenStreetMap via the OSM API — ODbL 1.0, © OpenStreetMap contributors',
  }),
  Object.freeze({
    id: 'lignes-france-waterways',
    entry: 'france-waterways',
    label: msg('France watercourses'),
    family: 'river',
    icon: 'water_drop',
    source: 'BD TOPO (IGN) — Licence Ouverte 2.0',
  }),
  Object.freeze({
    id: 'lignes-france-lakes',
    entry: 'france-lakes',
    label: msg('France water bodies'),
    family: 'lake',
    icon: 'water_drop',
    source: 'BD TOPO (IGN) — Licence Ouverte 2.0',
  }),
  Object.freeze({
    id: 'lignes-france-rail',
    entry: 'france-rail',
    label: msg('France railways'),
    family: 'rail',
    icon: 'timeline',
    source: 'BD TOPO (IGN) — Licence Ouverte 2.0',
  }),
  Object.freeze({
    id: 'lignes-france-risques',
    entry: 'france-georisques',
    label: msg('France risk zones'),
    family: 'route',
    icon: 'timeline',
    source:
      'Géorisques — WFS ouvert, zonages localisés (Licence Ouverte 2.0)',
  }),
  Object.freeze({
    id: 'lignes-trajets',
    entry: 'trajets',
    label: msg('Journeys'),
    family: 'route',
    icon: 'timeline',
    source:
      'OpenFlights, ODbL 1.0 — arcs derived from the two airports of each link',
  }),
]);

/** Construit les sept couches linéaires de l'application. */
export function createApplicationGeometryLines() {
  return GEOMETRY_LINE_LAYERS.map((config) =>
    createGeometryLinesLayer({
      ...config,
      color: FAMILY_COLORS[config.family],
    }),
  );
}
