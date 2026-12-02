/**
 * Résolution du point d'une ligne, partagée par le serveur HTTP et par le scan
 * du monde entier (`world-worker.mjs`).
 *
 * Rien n'est inventé : coordonnée du registre (`address` ou `exact`), sinon
 * centre mesuré de la ville (`city`), sinon commune du gazetteer (`city`),
 * sinon centre mesuré du pays (`country`), sinon point de libellé Natural Earth
 * (`country`), sinon rien — la ligne est comptée comme non placée, jamais posée
 * à (0, 0). Le même code sert les deux chemins, donc les compteurs du scan et
 * les points du GeoJSON ne peuvent pas diverger.
 */

/** Forme comparable d'un nom de ville : accents latins retirés, casse pliée. */
export const foldText = (value) =>
  String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

export const coordinate = (value, limit) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && Math.abs(parsed) <= limit ? parsed : null;
};

const safeColumns = (value) =>
  (Array.isArray(value) ? value : [])
    .map((column) => String(column || '').trim())
    .filter((column) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(column));

/** Codes binaires du mode monde : deux bits par precision et par provenance. */
export const PRECISION_CODES = Object.freeze({
  address: 0,
  exact: 1,
  city: 2,
  country: 3,
});
export const SOURCE_CODES = Object.freeze({
  register: 0,
  companies: 1,
  gazetteer: 2,
  'natural-earth': 3,
});

/** Clés de recherche des centres mesurés, comme les construisait le serveur. */
export function placeMaps({ places = [], centroids = [] } = {}) {
  const byCity = new Map();
  for (const place of places)
    if (place.country && place.city)
      byCity.set(`${place.country}|${foldText(place.city)}`, place);
  const byCountry = new Map();
  for (const centroid of centroids)
    if (centroid.country) byCountry.set(String(centroid.country), centroid);
  return { places: byCity, centroids: byCountry };
}

/** Clés des packs Natural Earth (libellés pays, gazetteer de communes). */
export function gazetteerMap(pack) {
  const map = new Map();
  for (const place of pack?.places || [])
    if (place.country && place.name)
      map.set(`${place.country}|${foldText(place.name)}`, place);
  return map;
}

export function countryLabelMap(pack) {
  const map = new Map();
  for (const country of pack?.countries || [])
    if (country?.iso2) map.set(String(country.iso2).toUpperCase(), country);
  return map;
}

/**
 * @param {{point: object, places: Map, centroids: Map, reference: Map, gazetteer: Map}} options
 * @returns {((row: object) => {lat: number, lon: number, precision: string, source: string}|null)|null}
 */
export function createPointResolver({ point, places, centroids, reference, gazetteer }) {
  if (!point || typeof point !== 'object') return null;
  const latColumn = safeColumns([point.lat])[0] || 'lat';
  const lonColumn = safeColumns([point.lon])[0] || 'lon';
  const cityColumn = safeColumns([point.city])[0] || 'city';
  const countryColumn = safeColumns([point.country])[0] || 'country';
  const addressColumn = safeColumns([point.address])[0] || null;
  return (row) => {
    const latitude = coordinate(row[latColumn], 90);
    const longitude = coordinate(row[lonColumn], 180);
    if (latitude !== null && longitude !== null) {
      /* Une coordonnée de registre porte souvent l'adresse : on le dit. */
      const street = addressColumn ? String(row[addressColumn] ?? '').trim() : '';
      return {
        lat: latitude,
        lon: longitude,
        precision: street ? 'address' : 'exact',
        source: 'register',
      };
    }
    const country = row[countryColumn] ? String(row[countryColumn]).toUpperCase() : null;
    const city = row[cityColumn] ? String(row[cityColumn]) : null;
    if (country && city) {
      const place = places.get(`${country}|${foldText(city)}`);
      if (place) return { lat: place.lat, lon: place.lon, precision: 'city', source: 'companies' };
      const known = gazetteer.get(`${country}|${foldText(city)}`);
      if (known)
        return { lat: known.lat, lon: known.lon, precision: 'city', source: 'gazetteer' };
    }
    if (country) {
      const centroid = centroids.get(country);
      if (centroid)
        return { lat: centroid.lat, lon: centroid.lon, precision: 'country', source: 'companies' };
      const label = reference.get(country);
      if (label)
        return { lat: label.lat, lon: label.lon, precision: 'country', source: 'natural-earth' };
    }
    return null;
  };
}
