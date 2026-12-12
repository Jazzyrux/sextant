/**
 * Géorisques — les risques recensés par commune.
 *
 * L'API Gaspar publie, pour une commune, la liste de ses risques. Elle ne
 * publie AUCUNE coordonnée. Le point n'est donc pas un point de risque : c'est
 * le centre publié de la commune, lu sur l'API géographique officielle. La
 * couche le déclare (`positionBasis: 'commune-centre'`) et la fiche le répète.
 *
 * La liste des communes est fixée dans la couche : dix communes de France
 * métropolitaine. Une commune dont le centre ou la liste échoue est comptée
 * comme non posée, jamais déplacée ailleurs.
 */
import { communeCentres, fetchJson } from './http.mjs';

const ENDPOINT = 'https://www.georisques.gouv.fr/api/v1/gaspar/risques';
const COMMUNES = Object.freeze([
  '75056', // Paris
  '13055', // Marseille
  '69123', // Lyon
  '31555', // Toulouse
  '44109', // Nantes
  '67482', // Strasbourg
  '59350', // Lille
  '35238', // Rennes
  '33063', // Bordeaux
  '06088', // Nice
]);
const MAX_PAGES = 5;
const PAGE_SIZE = 50;

/** Toutes les pages de risques d'une commune, en libellés uniques. */
export async function communeRisks(code, { fetchImpl = globalThis.fetch, maxBytes } = {}) {
  const labels = [];
  let nom = null;
  let totalPages = 1;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const body = await fetchJson(
      `${ENDPOINT}?code_insee=${encodeURIComponent(code)}&page=${page}&page_size=${PAGE_SIZE}`,
      { fetchImpl, maxBytes },
    );
    const rows = Array.isArray(body?.data) ? body.data : [];
    if (!rows.length) break;
    for (const row of rows) {
      if (!nom && row?.libelle_commune) nom = String(row.libelle_commune);
      for (const risk of Array.isArray(row?.risques_detail) ? row.risques_detail : []) {
        const label = String(risk?.libelle_risque_long || '').trim();
        if (label && !labels.includes(label)) labels.push(label);
      }
    }
    totalPages = Number(body?.total_pages) || totalPages;
    if (page >= totalPages) break;
  }
  return { labels, nom };
}

export const LAYER = Object.freeze({
  id: 'fr-georisques-risks',
  label: 'Risques naturels et technologiques par commune',
  country: 'FR',
  area: '10 communes de France métropolitaine',
  theme: 'environnement',
  icon: '⚠',
  color: '#fb923c',
  portal: 'https://www.georisques.gouv.fr',
  dataset: 'Géorisques — risques recensés par commune (Gaspar)',
  datasetUrl: 'https://www.georisques.gouv.fr/',
  resourceUrl: ENDPOINT,
  licence: 'Licence Ouverte 2.0',
  fields: {
    name: ['libelle_commune'],
    street: [],
    locality: [],
    postcode: [],
    category: ['risque_principal'],
    notes: ['code_insee', 'risques'],
  },
  maxPoints: 200,
  ttlHours: 720,
  positionBasis: 'commune-centre',
  positionSource: 'geo.api.gouv.fr — centre publié de la commune',
  note:
    'Géorisques ne publie aucune coordonnée : chaque point est le centre de la commune (geo.api.gouv.fr), pas un point de risque ; la liste des 10 communes est fixée dans la couche.',
  read: async ({ fetchImpl = globalThis.fetch, maxBytes } = {}) => {
    const features = [];
    for (const code of COMMUNES) {
      let centre;
      let risks;
      try {
        centre = (await communeCentres([code], { fetchImpl })).get(code);
        if (!centre) continue;
        risks = await communeRisks(code, { fetchImpl, maxBytes });
      } catch {
        // Une commune en échec ne déplace personne : elle n'est pas publiée.
        continue;
      }
      const nom = risks.nom || centre.nom || code;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [centre.lon, centre.lat] },
        properties: {
          code_insee: code,
          libelle_commune: nom,
          risque_principal: risks.labels[0] || null,
          risques: risks.labels.join(' · ') || null,
          nombre_risques: risks.labels.length,
        },
      });
    }
    if (!features.length) throw new Error('aucune commune posée : centres et risques illisibles');
    return { type: 'FeatureCollection', features };
  },
});
