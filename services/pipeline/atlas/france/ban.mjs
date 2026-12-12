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
 * contenir des virgules : le lecteur partagé (`csv.mjs`) coupe sur les deux
 * séparateurs, ce qui abîmerait ces valeurs. Cette couche découpe donc sur le
 * seul point-virgule, en respectant les guillemets.
 */

import { fetchTextMaybeGzip } from './http.mjs';

const DELIMITER = ';';

function splitLine(line) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === DELIMITER) {
      cells.push(cell);
      cell = '';
    } else cell += char;
  }
  cells.push(cell);
  return cells;
}

/** Les lignes du fichier, colonne par colonne, sans rien compléter. */
export function banRows(text) {
  const rows = [];
  let header = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cells = splitLine(raw);
    if (!header) {
      header = cells.map((cell) => cell.trim());
      continue;
    }
    const row = {};
    for (let index = 0; index < header.length; index += 1)
      row[header[index]] = (cells[index] ?? '').trim();
    rows.push(row);
  }
  return rows;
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
    'Fichier du département 976 seulement, tronqué aux 12 000 premières adresses (53 091 lignes publiées le 2026-12-12) : la couche est partielle et le dit.',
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
    return { type: 'FeatureCollection', features };
  },
});
