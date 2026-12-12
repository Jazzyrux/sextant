/**
 * DVF — les ventes immobilières géolocalisées.
 *
 * Le fichier géolocalisé des Demandes de valeurs foncières publie une ligne par
 * mutation et par lot, avec ses coordonnées (`longitude`, `latitude`). Cette
 * couche lit le millésime 2024 du département 2A (Corse-du-Sud) : 7 503 lignes
 * publiées le 2026-12-12. Aucun point n'est dérivé : une ligne sans coordonnée
 * est écartée et comptée, jamais déplacée.
 *
 * L'identifiant d'une feature est `mutation:disposition:lot` : deux lots de la
 * même vente restent deux points distincts, et aucun ne remplace l'autre.
 */

import { fetchTextMaybeGzip } from './http.mjs';
import { parseCsv } from './csv.mjs';

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(String(value).replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

function textOrNull(value) {
  const text = String(value ?? '').trim();
  return text ? text : null;
}

/** Une ligne DVF, en feature ponctuelle ; `null` si la position manque. */
function featureOf(row) {
  const lon = numberOrNull(row.longitude);
  const lat = numberOrNull(row.latitude);
  if (lon === null || lat === null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  const mutation = textOrNull(row.id_mutation);
  if (!mutation) return null;
  const lot = textOrNull(row.lot1_numero);
  const valeur = numberOrNull(row.valeur_fonciere);
  const surface = numberOrNull(row.surface_reelle_bati);
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: {
      id: `${mutation}:${textOrNull(row.numero_disposition) || '0'}:${lot || '0'}`,
      date_mutation: textOrNull(row.date_mutation),
      nature_mutation: textOrNull(row.nature_mutation),
      adresse_nom_voie: textOrNull(row.adresse_nom_voie),
      nom_commune: textOrNull(row.nom_commune),
      code_postal: textOrNull(row.code_postal),
      code_commune: textOrNull(row.code_commune),
      type_local: textOrNull(row.type_local),
      valeur_fonciere: valeur,
      surface_reelle_bati: surface,
    },
  };
}

export const LAYER = Object.freeze({
  id: 'fr-dvf-sales',
  label: 'Ventes immobilières géolocalisées (DVF)',
  country: 'FR',
  area: 'Corse-du-Sud (2A)',
  theme: 'urbanisme',
  icon: '⌂',
  color: '#fbbf24',
  portal: 'https://www.data.gouv.fr',
  dataset: 'Demandes de valeurs foncières géolocalisées — 2024, département 2A',
  datasetUrl:
    'https://www.data.gouv.fr/datasets/demandes-de-valeurs-foncieres-geolocalisees',
  resourceUrl:
    'https://files.data.gouv.fr/geo-dvf/latest/csv/2024/departements/2A.csv.gz',
  licence: 'Licence Ouverte 2.0',
  fields: {
    name: [],
    street: ['adresse_nom_voie'],
    locality: ['nom_commune'],
    postcode: ['code_postal'],
    category: ['nature_mutation'],
    notes: ['date_mutation', 'type_local', 'valeur_fonciere'],
  },
  metrics: {
    valeur_fonciere: ['valeur_fonciere'],
    surface: ['surface_reelle_bati'],
  },
  maxPoints: 12000,
  ttlHours: 168,
  note:
    'Un point par ligne de mutation publiée avec ses coordonnées, millésime 2024 et département 2A seulement ; une ligne sans coordonnée est écartée.',
  /** Le lecteur : le CSV compressé DVF, converti en points publiés. */
  async read({ fetchImpl = globalThis.fetch, maxBytes } = {}) {
    const text = await fetchTextMaybeGzip(LAYER.resourceUrl, {
      fetchImpl,
      maxBytes,
    });
    const { rows } = parseCsv(text);
    const features = [];
    for (const row of rows) {
      const feature = featureOf(row);
      if (feature) features.push(feature);
    }
    return { type: 'FeatureCollection', features };
  },
});
