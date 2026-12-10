/**
 * Couche 1 — données déclarées. Les produits NOAA nowCOAST et leurs bornes.
 * Aucune logique : un autre fichier lit ces constantes.
 *
 * `radar` ne couvre que les États-Unis (CONUS) : ailleurs sur le globe,
 * l'absence de pluie observée n'est pas une panne.
 */
export const BASE = 'https://nowcoast.noaa.gov/geoserver/observations/';
export const HOUR = 3600_000;

export const PRODUCTS = Object.freeze({
  lightning: Object.freeze({
    service: 'lightning_detection',
    layer: 'ldn_lightning_strike_density',
    style: 'lightning_density',
    title: 'Lightning density · 15 min',
    coverage:
      'Pacific and Americas: 110°E across the dateline to 0°, 25°S–80°N; not global coverage.',
    description:
      'Observed 15-minute lightning strike density on an approximately 8 km grid, scaled as strikes/km²/min ×10³. Ground-network density, not individual GLM flashes.',
    attribution: 'NOAA/NWS nowCOAST; derived from Vaisala NLDN/GLD360',
    metadataTtlMs: 600_000,
    image: Object.freeze({ width: 4096, height: 2048 }),
  }),
  radar: Object.freeze({
    service: 'weather_radar',
    layer: 'conus_base_reflectivity_mosaic',
    style: 'weather_radar_base_reflectivity',
    title: 'CONUS radar reflectivity',
    coverage:
      'Contiguous United States; gaps do not establish absence of precipitation.',
    description:
      'Observed MRMS radar base reflectivity (dBZ), approximately 1 km and 4-minute updates; not a rainfall forecast.',
    image: Object.freeze({ width: 4096, height: 2048 }),
  }),
  clouds: Object.freeze({
    service: 'satellite',
    layer: 'global_longwave_imagery_mosaic',
    style: 'reflectance',
    title: 'Global satellite infrared',
    coverage:
      'Global mosaic with incomplete polar coverage; nominal coverage 60°S–60°N.',
    description:
      'Longwave infrared cloud and land/sea temperature patterns, approximately 3 km; hourly updates with 2–3 hour source latency. Not a cloud-only mask.',
    image: Object.freeze({ width: 2048, height: 1024 }),
  }),
  'clouds-regional': Object.freeze({
    service: 'satellite',
    layer: 'goes_longwave_imagery',
    style: 'goes-lir',
    title: 'GOES regional satellite infrared',
    coverage:
      'GOES East/West regional North American coverage; not a global image.',
    description:
      'GOES-19/18 longwave infrared Band 14 cloud and surface temperature patterns, approximately 2 km and 5-minute updates. Not a cloud-only mask.',
    image: Object.freeze({ width: 4096, height: 2048 }),
  }),
});

/**
 * Le catalogue publié par `/api/weather/products`. Les identifiants et leurs
 * champs ne changent pas : le client lit ce que la couche déclare déjà.
 */
export function weatherProductCatalog() {
  return {
    schemaVersion: 1,
    products: Object.entries(PRODUCTS).map(([id, spec]) => ({
      id,
      title: spec.title,
      coverage: spec.coverage,
      description: spec.description,
      attribution: spec.attribution ?? 'NOAA/NWS/NESDIS nowCOAST',
      image: { ...spec.image },
    })),
  };
}

// Whole-extent images: 2:1 sizes up to each product's largest (the default).
export const IMAGE_SIZES = Object.freeze([
  '1024x512',
  '2048x1024',
  '4096x2048',
]);
// Detail windows: any product up to 4096×2048 (the default).
export const DETAIL_IMAGE = Object.freeze({ width: 4096, height: 2048 });
export const BBOX_STEP = 0.25;
export const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
