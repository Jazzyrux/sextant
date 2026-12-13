/**
 * Australie — les bassins versants de Brisbane (jeu ouvert CC BY 4.0).
 *
 * Le jeu publie des polygones. L'atlas dessine des points : chaque bassin est
 * posé à son centroïde, et `positionBasis` le déclare — la position n'est
 * jamais plus fine que ce que la source dit.
 */
const EXPORT =
  'https://data.brisbane.qld.gov.au/api/explore/v2.1/catalog/datasets/waterway-catchment-catchment-areas/exports/geojson';

export const LAYER = Object.freeze({
  id: 'au-brisbane-catchments',
  label: 'Bassins versants de Brisbane',
  country: 'AU',
  area: 'Brisbane (QLD)',
  theme: 'eau',
  icon: '≈',
  color: '#38bdf8',
  portal: 'https://data.brisbane.qld.gov.au',
  dataset: 'Waterway — Catchment — Catchment areas',
  datasetUrl:
    'https://data.brisbane.qld.gov.au/explore/dataset/waterway-catchment-catchment-areas',
  resourceUrl: EXPORT,
  licence: 'CC BY 4.0',
  fields: {
    name: ['name'],
    street: [],
    locality: [],
    postcode: [],
    category: [],
    notes: ['shape_area'],
  },
  maxPoints: 500,
  ttlHours: 720,
  positionBasis: 'polygon-centroid',
  positionEstimated: true,
  note:
    'Bassins versants publiés en polygones ; l’atlas les pose à leur centroïde, signalé comme estimé. La source couvre Brisbane, pas l’Australie entière.',
  read: async ({ fetchImpl = globalThis.fetch, maxBytes } = {}) => {
    const response = await fetchImpl(EXPORT, {
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (maxBytes && bytes.byteLength > maxBytes)
      throw new Error(`fichier de ${bytes.byteLength} o au-delà du plafond`);
    const body = JSON.parse(new TextDecoder().decode(bytes));
    const features = Array.isArray(body?.features) ? body.features : [];
    if (body?.type !== 'FeatureCollection' || !features.length)
      throw new Error('réponse sans FeatureCollection : aucun bassin posé');
    return {
      type: 'FeatureCollection',
      features,
      published: features.length,
      pages: 1,
      truncated: false,
    };
  },
});
