/**
 * Base Adresse Nationale — une couche, un département.
 *
 * La BAN publie un fichier CSV par département, remis à jour chaque jour. Le
 * fichier 976 (Mayotte) est celui que cette couche lit : 53 091 adresses
 * publiées le 2026-12-12. Chaque ligne porte ses coordonnées publiées (`lon`,
 * `lat`) : aucun point n'est géocodé ni déplacé. Une ligne sans coordonnée
 * exploitable est écartée, jamais posée à (0, 0).
 *
 * Le fichier est séparé par des points-virgules, et ses valeurs peuvent
 * contenir des virgules : le lecteur partagé (`csv.mjs`) reçoit donc le
 * séparateur en paramètre, au lieu d'en avoir une seconde copie ici.
 */

import { parseCsv } from './csv.mjs';
import { fetchTextMaybeGzip } from './http.mjs';

/** Les lignes du fichier, colonne par colonne, sans rien compléter. */
export function banRows(text) {
  return parseCsv(text, { delimiter: ';' }).rows;
}

function numberOrNull(value) {
  if (value === '') return null;
  const number = Number(String(value).replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

/** Une ligne BAN, en feature ponctuelle ; `null` si la position manque. */
function featureOf(row, index) {
  const lon = numberOrNull(row.lon ?? row.longitude);
  const lat = numberOrNull(row.lat ?? row.latitude);
  if (lon === null || lat === null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: {
      id: row.id || `ban-${index}`,
      numero: row.numero || null,
      nom_voie: row.nom_voie || null,
      nom_commune: row.nom_commune || null,
      code_postal: row.code_postal || null,
      code_insee: row.code_insee || null,
      type: row.type_position || null,
      source: 'BAN',
    },
  };
}

export const LAYER = Object.freeze({
  id: 'fr-ban-adresses',
  label: 'Adresses de la Base Adresse Nationale',
  country: 'FR',
  area: 'Mayotte (976)',
  theme: 'administrations',
  icon: '⌂',
  color: '#94a3b8',
  portal: 'https://adresse.data.gouv.fr',
  dataset: 'Base Adresse Nationale — adresses du département 976',
  datasetUrl: 'https://adresse.data.gouv.fr/data/ban/adresses/latest/',
  resourceUrl:
    'https://adresse.data.gouv.fr/data/ban/adresses/latest/csv/adresses-976.csv.gz',
  licence: 'Licence Ouverte 2.0 (Etalab)',
  fields: {
    name: ['nom_voie'],
    street: ['nom_voie'],
    locality: ['nom_commune'],
    postcode: ['code_postal'],
    category: ['type'],
    notes: ['numero', 'code_insee'],
  },
  maxPoints: 12000,
  ttlHours: 24,
  note:
    'Fichier du département 976 seulement : le fichier est lu en entier (53 091 lignes publiées le 2026-12-12), la carte en dessine 12 000 ; le relevé écrit les deux nombres.',
  /** Le lecteur : le CSV compressé de la BAN, converti en points publiés. */
  async read({ fetchImpl = globalThis.fetch, maxBytes } = {}) {
    const text = await fetchTextMaybeGzip(LAYER.resourceUrl, {
      fetchImpl,
      maxBytes,
    });
    const rows = banRows(text);
    const features = [];
    for (let index = 0; index < rows.length; index += 1) {
      const feature = featureOf(rows[index], index);
      if (feature) features.push(feature);
    }
    // Le fichier est lu en entier : `lu` vaut toutes ses lignes, `published`
    // les adresses posables, et le plafond ne coupe que le dessin.
    return {
      type: 'FeatureCollection',
      features,
      published: rows.length,
      pages: 1,
      truncated: rows.length > LAYER.maxPoints,
    };
  },
});
