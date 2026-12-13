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
import { readPaged } from '../paging.mjs';

const WFS_ENDPOINT = 'https://data.geopf.fr/wfs/ows';
const TYPENAME = 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle';
const COMMUNE = '34172';
const SPAN_DEGREES = 0.02;
// La page du WFS ne coupe pas la couche : `readPaged` avance par `STARTINDEX`
// jusqu'à la dernière parcelle, et refuse une lecture qui s'arrêterait à son
// plafond de pages.
const COUNT = 5000;
// La lecture va jusqu'à la dernière page. Aucun plafond de dessin : toutes les
// parcelles lues sont posées. 100 pages couvrent 500 000 parcelles dans la
// fenêtre ; au-delà, la lecture lève une erreur au lieu de rendre une page.
const MAX_PAGES = 100;

/** L'URL de la lecture : WFS 2.0, EPSG:4326, ordre lat,lon. */
export function wfsUrl({ lat, lon, count = COUNT, startIndex = 0 }) {
  const url = new URL(WFS_ENDPOINT);
  url.searchParams.set('SERVICE', 'WFS');
  url.searchParams.set('VERSION', '2.0.0');
  url.searchParams.set('REQUEST', 'GetFeature');
  url.searchParams.set('TYPENAME', TYPENAME);
  url.searchParams.set('SRSNAME', 'EPSG:4326');
  url.searchParams.set('COUNT', String(count));
  if (startIndex > 0) url.searchParams.set('STARTINDEX', String(startIndex));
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
  ttlHours: 168,
  note:
    'Parcelles publiées à leur centroïde par l’atlas, signalé comme estimé ; la fenêtre lue est un carré de 0,04° autour du centre de Montpellier, pas la limite communale. La fenêtre est lue page par page jusqu’à la dernière parcelle : aucune n’est écartée par un plafond.',
  read: async ({ fetchImpl = globalThis.fetch, maxBytes } = {}) => {
    const centres = await communeCentres([COMMUNE], { fetchImpl });
    const centre = centres.get(COMMUNE);
    if (!centre)
      throw new Error('centre de Montpellier introuvable : aucune parcelle posée');
    // La fenêtre est lue page par page : le WFS avance par `STARTINDEX`, et
    // `numberMatched` dit le total publié. Le dessin, lui, reste plafonné.
    const paged = await readPaged({
      pageSize: COUNT,
      maxPages: MAX_PAGES,
      fetchPage: async (page, size) => {
        const body = await fetchJson(
          wfsUrl({
            lat: centre.lat,
            lon: centre.lon,
            count: size,
            startIndex: page * size,
          }),
          { fetchImpl, maxBytes },
        );
        if (body?.type !== 'FeatureCollection')
          throw new Error('réponse WFS sans FeatureCollection');
        const matched = Number(body?.numberMatched);
        return {
          features: Array.isArray(body?.features) ? body.features : [],
          ...(Number.isFinite(matched) ? { published: matched } : {}),
        };
      },
    });
    const features = paged.features.map((feature) => ({
      type: 'Feature',
      id: feature?.id || undefined,
      geometry: feature?.geometry || null,
      properties: parcelProperties(feature?.properties, 'PCI'),
    }));
    if (!features.length)
      throw new Error('aucune parcelle posée : la fenêtre WFS est vide');
    if (paged.published > features.length)
      throw new Error(
        `lecture incomplète : ${features.length} parcelles lues sur ${paged.published} publiées`,
      );
    return {
      type: 'FeatureCollection',
      features,
      published: paged.published,
      pages: paged.pages,
    };
  },
});
