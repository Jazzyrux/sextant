/**
 * Couche 3 — composition. Métadonnées d'un produit NOAA : cache, repli et
 * description publiée.
 *
 * Le module enchaîne le transport (`upstream`), le calcul pur
 * (`parseWeatherCapabilities`) et la file partagée (`shared`). Il ne parle pas
 * HTTP : il rend un objet ou lève une erreur typée.
 */
import { BASE, PRODUCTS, HOUR } from './products.js';
import { parseWeatherCapabilities } from './metadata.js';
import { failure } from './units.js';

export function createWeatherSource({ shared, hasOperation, upstream, now }) {
  const metadata = new Map();
  const attempts = new Map();

  async function getMetadata(product, signal) {
    signal.throwIfAborted();
    const old = metadata.get(product);
    const spec = PRODUCTS[product];
    if (old && now() - old.fetchedAt < (spec.metadataTtlMs ?? 120_000))
      return { ...old, stale: false };
    try {
      if (
        now() - (attempts.get(product) ?? -Infinity) < 30_000 &&
        !hasOperation(`metadata:${spec.service}`)
      )
        throw failure('weather_upstream_unavailable');
      attempts.set(product, now());
      const url = `${BASE}${spec.service}/ows?service=WMS&version=1.3.0&request=GetCapabilities`;
      const xml = await shared(
        `metadata:${spec.service}`,
        (activeSignal) => upstream(url, activeSignal),
        signal,
      );
      const value = {
        ...parseWeatherCapabilities(xml, product, now()),
        fetchedAt: now(),
      };
      metadata.set(product, value);
      return { ...value, stale: false };
    } catch (error) {
      if (signal.aborted) attempts.delete(product);
      signal.throwIfAborted();
      if (error.status === 429) throw error;
      if (old && now() - old.fetchedAt <= HOUR) return { ...old, stale: true };
      throw failure('weather_metadata_unavailable');
    }
  }

  function describe(product, value) {
    const spec = PRODUCTS[product];
    const time = value?.times.at(-1) ?? null;
    return {
      schemaVersion: 1,
      product,
      title: spec.title,
      coverage: spec.coverage,
      description: spec.description,
      source: 'NOAA nowCOAST',
      attribution: spec.attribution ?? 'NOAA/NWS/NESDIS nowCOAST',
      bounds: value?.bounds ?? null,
      times: value?.times ?? [],
      latest: time,
      time,
      observedAt: time,
      fetchedAt: value?.fetchedAt ?? null,
      stale: value?.stale ?? true,
      unavailable: !value,
      reason: !value
        ? 'Weather imagery unavailable'
        : value.stale
          ? 'Cached weather metadata; upstream unavailable'
          : null,
      tileSize: 256,
      maxLevel: 6,
      tilingScheme: 'geographic',
      tileTemplate: time
        ? `/api/weather/tile?product=${product}&time=${encodeURIComponent(time)}&z={z}&x={x}&y={y}`
        : null,
      imageUrl: time
        ? `/api/weather/image?product=${product}&time=${encodeURIComponent(time)}`
        : null,
      imageSize: { ...spec.image },
    };
  }

  return { getMetadata, describe };
}
