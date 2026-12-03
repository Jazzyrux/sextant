/**
 * Les fournisseurs Sextant exposés par le pipeline.
 *
 * Le pipeline ne réimplémente pas chaque provider : il possède une porte
 * unique, avec une liste blanche de préfixes `/api` et le nom du service qui
 * les sert. Un préfixe absent de cette table n'est jamais proxifié. CKAN, la
 * macro et le carnet d'entreprises gardent leurs routes spécialisées ; les
 * autres fournisseurs passent par `/api/pipeline/provider/<id>/...`.
 */

const sextant = (id, label, root, capabilities = ['read']) => ({
  id,
  label,
  root,
  transport: 'sextant',
  capabilities,
});

const starnet = (id, label, root, capabilities = ['read']) => ({
  id,
  label,
  root,
  transport: 'starnet',
  capabilities,
});

export const PROVIDER_SOURCES = Object.freeze([
  sextant('news', 'Actualités', '/api/news', ['read']),
  sextant('flights', 'Vols', '/api/flights', ['read', 'track']),
  sextant('adsbdb', 'adsbdb', '/api/adsbdb', ['read']),
  sextant('military', 'Vols militaires', '/api/military', ['read']),
  sextant('vessels', 'Navires', '/api/vessels', ['read', 'track']),
  sextant('cctv', 'Caméras CCTV', '/api/cctv', ['read', 'frame']),
  sextant('radio', 'Radio', '/api/radio', ['read', 'click']),
  sextant('transit', 'Transports en commun', '/api/transit', ['read']),
  sextant('rail', 'Rail', '/api/rail', ['read']),
  sextant('gbfs', 'Vélos en libre-service', '/api/gbfs', ['read']),
  sextant('tomtom', 'Trafic TomTom', '/api/tomtom', ['read', 'tile']),
  sextant('weather', 'Météo', '/api/weather', ['read', 'image']),
  sextant('weather-effects', 'Effets météo', '/api/weather-effects', ['read']),
  sextant('wind', 'Vent', '/api/wind', ['read', 'grid']),
  sextant('cyclones', 'Cyclones', '/api/cyclones', ['read']),
  sextant('fire-perimeters', 'Périmètres incendie', '/api/fire-perimeters', [
    'read',
  ]),
  sextant('firms', 'Incendies FIRMS', '/api/firms', ['read', 'status']),
  sextant('drone-airspace', 'Espace aérien drone', '/api/drone-airspace', [
    'read',
  ]),
  sextant('shipwrecks', 'Épaves', '/api/shipwrecks', ['read']),
  sextant(
    'military-installations',
    'Installations militaires',
    '/api/military-installations',
    ['read', 'search'],
  ),
  sextant('celestrak', 'Satellites CelesTrak', '/api/celestrak', ['read']),
  sextant('celestrak-satcat', 'Catalogue SATCAT', '/api/celestrak-satcat', [
    'read',
  ]),
  sextant('launches', 'Lancements', '/api/launches', ['read']),
  sextant('gnss-integrity', 'Intégrité GNSS', '/api/gnss-integrity', ['read']),
  sextant('mapillary', 'Mapillary', '/api/mapillary', ['read', 'tile']),
  sextant('inaturalist', 'iNaturalist', '/api/inaturalist', ['read', 'grid']),
  sextant('acartia', 'Acartia', '/api/acartia', ['read']),
  sextant('ghostmaps', 'GhostMaps', '/api/ghostmaps', ['read', 'events']),
  sextant('overpass', 'Overpass', '/api/overpass', ['read', 'query']),
  sextant('osm', 'OpenStreetMap', '/api/osm', ['read']),
  sextant('google', 'Google Maps', '/api/google', ['read', 'search']),
  sextant('route', 'Itinéraires', '/api/route', ['read']),
  sextant('geocode', 'Géocodage', '/api/geocode', ['read', 'outline']),
  sextant('terrain', 'Relief', '/api/terrain', ['read']),
  sextant('regional-brief', 'Brief régional', '/api/regional-brief', ['read']),
  sextant('local-receivers', 'Récepteurs locaux', '/api/local-receivers', [
    'read',
  ]),
  starnet('intel', 'Intel StarNet', '/api/intel', ['read']),
  starnet('platform', 'Plateforme StarNet', '/api/platform', ['read']),
]);

export const PROVIDER_BY_ID = new Map(
  PROVIDER_SOURCES.map((source) => [source.id, source]),
);

/** Le préfixe d'URL `/api/<prefix>` qui appartient à un fournisseur. */
export function providerForPrefix(prefix) {
  return PROVIDER_BY_ID.get(String(prefix || '')) || null;
}

/**
 * Le chemin amont d'une lecture, sans permettre de sortir de son préfixe.
 * `rest` peut être vide ou commencer par `/`.
 */
export function providerPath(source, rest = '') {
  const id = String(source?.id || '');
  if (!PROVIDER_BY_ID.has(id)) throw new Error(`Fournisseur inconnu : ${id}`);
  const suffix = String(rest || '');
  if (
    suffix.includes('\0') ||
    suffix.includes('\\') ||
    suffix.includes('//') ||
    /%2e|%5c/i.test(suffix) ||
    suffix.split('/').includes('..')
  )
    throw new Error('Chemin de fournisseur invalide');
  if (suffix && !suffix.startsWith('/'))
    throw new Error('Le chemin doit commencer par /');
  return `${source.root}${suffix}`;
}

/** La liste publique, sans les détails internes du registre. */
export function providerDescriptors() {
  return PROVIDER_SOURCES.map((source) => ({
    id: source.id,
    label: source.label,
    description: `Fournisseur Sextant ${source.root}, lu via le pipeline.`,
    capabilities: source.capabilities,
    operations: ['read'],
    transport: source.transport,
    endpoint: `/api/pipeline/provider/${source.id}`,
  }));
}
