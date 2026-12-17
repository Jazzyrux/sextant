/**
 * Les couches linéaires de l'application, sans Cesium.
 *
 * Ce manifeste ne dessine rien : il nomme chaque couche, son relevé, sa famille
 * et sa source. `geometry.js` en fait des couches Cesium, et l'index de
 * recherche des couches le lit pour que ces couches existent dans le panneau —
 * une couche qui n'est pas dans l'index n'est atteignable par personne.
 *
 * Le nom passe par `msg()` : la table des noms (`src/ui/layerNames.js`) le
 * traduit à l'affichage. La ligne de source reste la phrase de la licence.
 */
import { msg } from '../../i18n/marker.js';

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
    source: 'BD TOPO (IGN) — WFS par zone visible, Licence Ouverte 2.0',
    flux: Object.freeze({ layer: 'waterways', fallbackEntry: 'rivers' }),
  }),
  Object.freeze({
    id: 'lignes-france-lakes',
    entry: 'france-lakes',
    label: msg('France water bodies'),
    family: 'lake',
    icon: 'water_drop',
    source: 'BD TOPO (IGN) — WFS par zone visible, Licence Ouverte 2.0',
    flux: Object.freeze({ layer: 'lakes', fallbackEntry: 'lakes' }),
  }),
  Object.freeze({
    id: 'lignes-france-roads',
    entry: 'france-roads',
    label: msg('France roads'),
    family: 'road',
    icon: 'timeline',
    source: 'BD TOPO (IGN) — WFS par zone visible, Licence Ouverte 2.0',
    flux: Object.freeze({ layer: 'roads', fallbackEntry: null }),
  }),
  Object.freeze({
    id: 'lignes-france-limites',
    entry: 'france-limites',
    label: msg('France administrative boundaries'),
    family: 'boundary',
    icon: 'timeline',
    source: 'IGN Admin Express — WFS par zone visible, Licence Ouverte 2.0',
    flux: Object.freeze({ layer: 'limites', fallbackEntry: null }),
  }),
  Object.freeze({
    id: 'lignes-france-limites-regions',
    entry: 'france-limites-regions',
    label: msg('France administrative boundaries — regions'),
    family: 'boundary',
    icon: 'timeline',
    source: 'IGN Admin Express — WFS par zone visible, Licence Ouverte 2.0',
    flux: Object.freeze({ layer: 'limitesRegions', fallbackEntry: null }),
  }),
  Object.freeze({
    id: 'lignes-france-limites-epci',
    entry: 'france-limites-epci',
    label: msg('France administrative boundaries — EPCI'),
    family: 'boundary',
    icon: 'timeline',
    source: 'IGN Admin Express — WFS par zone visible, Licence Ouverte 2.0',
    flux: Object.freeze({ layer: 'limitesEpci', fallbackEntry: null }),
  }),
  Object.freeze({
    id: 'lignes-france-limites-communes',
    entry: 'france-limites-communes',
    label: msg('France administrative boundaries — communes'),
    family: 'boundary',
    icon: 'timeline',
    source: 'IGN Admin Express — WFS par zone visible, Licence Ouverte 2.0',
    flux: Object.freeze({ layer: 'limitesCommunes', fallbackEntry: null }),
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
    source: 'Géorisques — WFS ouvert, zonages localisés (Licence Ouverte 2.0)',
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
