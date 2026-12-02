/**
 * Reference series: the yardstick a market share is compared against.
 *
 * Two distributions are never the same thing: where a population lives and where
 * a sector's revenue is booked. This module supplies the first one only, from
 * published orders of magnitude, and labels every figure with the basis it comes
 * from. Nothing here is a measured company figure, and nothing is extrapolated
 * per city: GDP per capita is a national value applied to a population, and the
 * result is marked `estimated` wherever it surfaces.
 *
 * Population is the metropolitan/urban-area figure (not the commune), 2022
 * vintage, rounded: shares are what the comparison uses, so the rounding is
 * immaterial, but the label is not.
 */

/** @typedef {{population: number, area: string}} CityReference */

/** @type {Record<string, CityReference>} */
export const CITY_REFERENCE = Object.freeze({
  Paris: { population: 11_100_000, area: 'aire d’attraction' },
  Lyon: { population: 2_300_000, area: 'aire d’attraction' },
  Marseille: { population: 1_900_000, area: 'aire d’attraction' },
  Bordeaux: { population: 1_050_000, area: 'aire d’attraction' },
  Toulouse: { population: 1_050_000, area: 'aire d’attraction' },
  Lille: { population: 1_200_000, area: 'aire d’attraction' },
  Nantes: { population: 950_000, area: 'aire d’attraction' },
  Strasbourg: { population: 800_000, area: 'aire d’attraction' },
  Bruxelles: { population: 2_100_000, area: 'région métropolitaine' },
  Genève: { population: 1_000_000, area: 'grand Genève' },
  Zurich: { population: 1_000_000, area: 'agglomération' },
  Londres: { population: 9_600_000, area: 'grand Londres' },
  Berlin: { population: 3_700_000, area: 'agglomération' },
  Munich: { population: 2_600_000, area: 'agglomération' },
  Madrid: { population: 6_700_000, area: 'communauté' },
  Barcelone: { population: 5_600_000, area: 'aire métropolitaine' },
  Milan: { population: 4_300_000, area: 'ville métropolitaine' },
  Lisbonne: { population: 2_900_000, area: 'aire métropolitaine' },
  Amsterdam: { population: 2_500_000, area: 'aire métropolitaine' },
  Copenhague: { population: 1_300_000, area: 'agglomération' },
  'New York': { population: 19_500_000, area: 'aire métropolitaine' },
  'San Francisco': { population: 4_700_000, area: 'aire de la baie' },
  Montréal: { population: 4_300_000, area: 'région métropolitaine' },
  Toronto: { population: 6_400_000, area: 'région métropolitaine' },
  Mexico: { population: 21_000_000, area: 'aire métropolitaine' },
  'São Paulo': { population: 22_000_000, area: 'aire métropolitaine' },
  Casablanca: { population: 3_700_000, area: 'agglomération' },
  Dakar: { population: 3_600_000, area: 'agglomération' },
  Abidjan: { population: 5_600_000, area: 'agglomération' },
  Dubaï: { population: 3_600_000, area: 'émirat' },
  Tokyo: { population: 37_000_000, area: 'grand Tokyo' },
  Singapour: { population: 5_900_000, area: 'pays-ville' },
  Sydney: { population: 5_300_000, area: 'aire métropolitaine' },
});

/**
 * Nominal GDP per capita, USD, 2023 order of magnitude. A national constant used
 * as a weight — never presented as a city-level income figure.
 */
export const GDP_PER_CAPITA = Object.freeze({
  FR: 44_000,
  BE: 54_000,
  CH: 99_000,
  GB: 49_000,
  DE: 53_000,
  ES: 33_000,
  IT: 38_000,
  PT: 25_000,
  NL: 62_000,
  DK: 68_000,
  US: 82_000,
  CA: 54_000,
  MX: 14_000,
  BR: 10_400,
  MA: 3_700,
  SN: 1_800,
  CI: 2_600,
  AE: 49_000,
  JP: 34_000,
  SG: 84_000,
  AU: 63_000,
});

export const REFERENCE_LABEL = Object.freeze({
  population:
    'Population d’agglomération 2022 (INSEE et offices statistiques, ordre de grandeur)',
  gdp: 'PIB nominal par habitant 2023 (Banque mondiale, ordre de grandeur)',
});

/**
 * Theoretical weight of each place, by population and by GDP proxy.
 *
 * @param {{name: string, country?: string}[]} places
 * @param {{weight?: 'population'|'gdp'}} [options]
 */
export function referenceWeights(places, { weight = 'population' } = {}) {
  const rows = places.map((place) => {
    const reference = CITY_REFERENCE[place.name] || null;
    const population = reference?.population ?? null;
    const gdpPerCapita =
      GDP_PER_CAPITA[String(place.country || '').toUpperCase()] ?? null;
    const value =
      population === null
        ? null
        : weight === 'gdp' && gdpPerCapita !== null
          ? population * gdpPerCapita
          : population;
    return {
      name: place.name,
      country: place.country || null,
      population,
      gdpPerCapita,
      value,
      basis:
        weight === 'gdp' && gdpPerCapita !== null ? 'estimated' : 'reported',
    };
  });
  const total = rows.reduce((sum, row) => sum + (row.value || 0), 0);
  return rows.map((row) => ({
    ...row,
    share: total > 0 && row.value !== null ? row.value / total : null,
  }));
}

/**
 * Observed vs theoretical distribution.
 *
 * `index` is the ratio observed/theoretical share: 2 means twice the weight its
 * population would predict. `points` is the gap in percentage points, which is
 * what a map reader can act on. Places without a reference keep `share: null`
 * and are never ranked against the others.
 *
 * @param {{places: {name: string, country?: string}[], observed: Map<string, number>|Record<string, number>,
 *   weight?: 'population'|'gdp'}} input
 */
export function compareDistribution({
  places,
  observed,
  weight = 'population',
}) {
  const observedOf = (name) =>
    observed instanceof Map
      ? (observed.get(name) ?? 0)
      : Number(observed[name] ?? 0);
  const weights = referenceWeights(places, { weight });
  const observedTotal = weights.reduce(
    (sum, row) => sum + observedOf(row.name),
    0,
  );
  const rows = weights
    .map((row) => {
      const value = observedOf(row.name);
      const observedShare = observedTotal > 0 ? value / observedTotal : null;
      return {
        name: row.name,
        country: row.country,
        observed: value,
        observedShare,
        theoreticalShare: row.share,
        points:
          observedShare !== null && row.share !== null
            ? Math.round((observedShare - row.share) * 1000) / 10
            : null,
        index:
          observedShare !== null && row.share
            ? Math.round((observedShare / row.share) * 100) / 100
            : null,
        basis: row.basis,
        population: row.population,
      };
    })
    .filter((row) => row.theoreticalShare !== null)
    .sort((left, right) => (right.index ?? 0) - (left.index ?? 0));
  return {
    weight,
    label: weight === 'gdp' ? REFERENCE_LABEL.gdp : REFERENCE_LABEL.population,
    total: observedTotal,
    rows,
    over: rows.filter((row) => (row.index ?? 0) >= 1.2),
    under: rows.filter((row) => (row.index ?? 1) <= 0.8),
  };
}
