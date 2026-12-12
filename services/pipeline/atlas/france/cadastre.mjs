/**
 * Cadastre — les parcelles du Plan cadastral informatisé (PCI).
 *
 * La couche lit le WFS de la Géoplateforme (data.geopf.fr), qui publie les
 * parcelles en GeoJSON. Aucune parcelle n'est déplacée : le WFS rend des
 * surfaces, et l'atlas les pose à leur centroïde en le signalant comme estimé.
 *
 * La fenêtre lue est un carré autour du centre publié de la commune, pas sa
 * limite administrative : une parcelle de bord peut manquer. La couche le dit
 * dans sa fiche et ne prétend pas couvrir la commune entière.
 */
import { communeCentres, fetchJson } from './http.mjs';

const WFS_ENDPOINT = 'https://data.geopf.fr/wfs/ows';
const TYPENAME = 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle';
const COMMUNE = '34172';
const SPAN_DEGREES = 0.02;
// Le plafond du WFS est celui de la couche : une fenêtre plus riche que
// 5 000 parcelles est alors coupée par l'atlas, qui le signale (`truncated`),
// au lieu d'être coupée en silence par le serveur.
const COUNT = 5000;

/** L'URL de la lecture : WFS 2.0, EPSG:4326, ordre lat,lon. */
export function wfsUrl({ lat, lon, count = COUNT }) {
  const url = new URL(WFS_ENDPOINT);
  url.searchParams.set('SERVICE', 'WFS');
  url.searchParams.set('VERSION', '2.0.0');
  url.searchParams.set('REQUEST', 'GetFeature');
  url.searchParams.set('TYPENAME', TYPENAME);
  url.searchParams.set('SRSNAME', 'EPSG:4326');
  url.searchParams.set('COUNT', String(count));
  url.searchParams.set('outputFormat', 'application/json');
  // WFS 2.0 avec EPSG:4326 attend lat,lon : l'ordre inverse rend 0 parcelle.
  url.searchParams.set(
    'BBOX',
    [
      (lat - SPAN_DEGREES).toFixed(6),
      (lon - SPAN_DEGREES).toFixed(6),
      (lat + SPAN_DEGREES).toFixed(6),
      (lon + SPAN_DEGREES).toFixed(6),
    ].join(','),
  );
  return url.href;
}

/** Les propriétés publiées, gardées seulement quand la parcelle les porte. */
function parcelProperties(properties, source) {
  const keep = {
    id: properties?.idu || properties?.id || properties?.gid || null,
    code_insee: properties?.code_insee || null,
    section: properties?.section || null,
    numero: properties?.numero || null,
    contenance: properties?.contenance ?? null,
    commune: properties?.nom_com || null,
  };
  const out = {};
  for (const [key, value] of Object.entries(keep)) {
    if (value !== null && value !== '') out[key] = value;
  }
  if (source) out.source = source;
  return out;
}

export const LAYER = Object.freeze({
  id: 'fr-cadastre-parcels',
  label: 'Parcelles cadastrales (Plan cadastral informatisé)',
  country: 'FR',
  area: 'Montpellier',
  theme: 'urbanisme',
  icon: '▦',
  color: '#a3a3a3',
  portal: 'https://data.geopf.fr',
  dataset: 'Plan cadastral informatisé — Parcellaire Express (PCI)',
  datasetUrl: 'https://geoservices.ign.fr/parcellaire-express-pci',
  resourceUrl: WFS_ENDPOINT,
  licence: 'Licence Ouverte 2.0',
  fields: {
    name: ['numero'],
    street: [],
    locality: ['commune'],
    postcode: [],
    category: ['section'],
    notes: ['code_insee', 'contenance'],
  },
  maxPoints: 5000,
  ttlHours: 168,
  note:
    'Parcelles publiées à leur centroïde par l’atlas, signalé comme estimé ; la fenêtre lue est un carré de 0,04° autour du centre de Montpellier, pas la limite communale.',
  read: async ({ fetchImpl = globalThis.fetch, maxBytes } = {}) => {
    const centres = await communeCentres([COMMUNE], { fetchImpl });
    const centre = centres.get(COMMUNE);
    if (!centre)
      throw new Error('centre de Montpellier introuvable : aucune parcelle posée');
    const body = await fetchJson(wfsUrl({ lat: centre.lat, lon: centre.lon }), {
      fetchImpl,
      maxBytes,
    });
    const features = Array.isArray(body?.features) ? body.features : [];
    if (body?.type !== 'FeatureCollection')
      throw new Error('réponse WFS sans FeatureCollection');
    // Le GeoJSON du WFS porte `numberMatched` : la fenêtre contient 17 408
    // parcelles, la couche n'en demande que 5 000. Un plafond atteint est un
    // snapshot tronqué, et le snapshot doit le dire au lieu de passer pour
    // complet.
    const matched = Number(body?.numberMatched);
    return {
      type: 'FeatureCollection',
      truncated: Number.isFinite(matched) && matched > features.length,
      features: features.map((feature) => ({
        type: 'Feature',
        id: feature?.id || undefined,
        geometry: feature?.geometry || null,
        properties: parcelProperties(feature?.properties, 'PCI'),
      })),
    };
  },
});
