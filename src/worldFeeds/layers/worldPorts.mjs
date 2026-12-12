/**
 * Couche « Ports mondiaux » : World Port Index (Pub. 150) de la NGA.
 *
 * Le backend de la NGA (`msi.nga.mil`) répond 503 ; le service cartographique
 * officiel de la NGA, tenu à jour (version octobre 2026), répond sans clé. Il
 * publie 3 807 ports, une géométrie ponctuelle, en Web Mercator (102100).
 *
 * `outSR=4326` demande la réponse en WGS 84 : la source rend alors `x` et `y`,
 * c'est-à-dire longitude et latitude, et rien n'est reprojeté ici. Une requête
 * porte 2 000 objets au plus (`resultRecordCount`) ; les pages se suivent par
 * `resultOffset` jusqu'au compte publié par `returnCountOnly`.
 *
 * Le point est celui de la source : aucun centre n'est calculé, et la fiche le
 * dit. Un port sans géométrie ne produit aucun point.
 */
import { msg } from '../../i18n/marker.js';

/** Adresse de la requête du service cartographique de la NGA. */
export const PORTS_QUERY_URL =
  'https://services2.arcgis.com/jUpNdisbWqRpMo35/arcgis/rest/services/WPI_Ports2017/FeatureServer/0/query';

/** Objets par page ; le service refuse davantage. */
export const PORTS_PAGE_SIZE = 2000;

/** Champs utiles du World Port Index, demandés page par page. */
export const PORTS_FIELDS = Object.freeze([
  'World_Port_Index_Number',
  'Region_Name',
  'Main_Port_Name',
  'Alternate_Port_Name',
]);

/** La requête qui publie le total : `returnCountOnly=true`. */
export function portCountUrl(entry) {
  const url = new URL(entry.sourceUrl);
  url.searchParams.set('where', '1=1');
  url.searchParams.set('returnCountOnly', 'true');
  url.searchParams.set('f', 'json');
  return url.toString();
}

/** Une page de ports, à partir de `offset`, dans l'ordre stable de la source. */
export function portPageUrl(entry, offset) {
  const url = new URL(entry.sourceUrl);
  const pageSize = Math.min(
    Number(entry.pageSize) || PORTS_PAGE_SIZE,
    PORTS_PAGE_SIZE,
  );
  url.searchParams.set('where', '1=1');
  url.searchParams.set('outFields', entry.outFields.join(','));
  url.searchParams.set('returnGeometry', 'true');
  // La source publie en Web Mercator : 4326 rend latitude et longitude directes.
  url.searchParams.set('outSR', '4326');
  // Même ordre d'une page à l'autre, sinon un décalage répète ou saute un port.
  url.searchParams.set('orderByFields', 'OBJECTID');
  url.searchParams.set('resultOffset', String(offset));
  url.searchParams.set('resultRecordCount', String(pageSize));
  url.searchParams.set('f', 'json');
  return url.toString();
}

export const WORLD_PORTS_ENTRY = Object.freeze({
  id: 'world-ports',
  kind: 'layer',
  label: msg('World ports'),
  category: 'transport',
  provider: 'National Geospatial-Intelligence Agency (NGA) — World Port Index',
  attribution: msg(
    'Source : World Port Index (Pub. 150), NGA, publication du gouvernement des États-Unis, domaine public',
  ),
  license: 'U.S. Public Domain (NGA)',
  access: 'live',
  reader: 'arcgis-ports',
  unit: 'ports',
  sourceUrl: PORTS_QUERY_URL,
  pageSize: PORTS_PAGE_SIZE,
  outFields: PORTS_FIELDS,
  // Deux pages de 2 000 objets pèsent moins d'un mégaoctet chacune.
  maxBytes: 12_000_000,
  timeoutMs: 120_000,
  cacheMs: 12 * 60 * 60 * 1000,
});
