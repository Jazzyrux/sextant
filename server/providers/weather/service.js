/**
 * Couche 3 — composition. Un manifeste ou une image NOAA, pour un produit.
 *
 * Le module valide la demande contre les métadonnées, choisit la fenêtre et
 * l'échelle, puis lit la réserve ou l'amont. Il ne connaît pas `req`/`res` :
 * il rend des octets ou lève une erreur typée.
 */
import {
  BASE,
  PRODUCTS,
  IMAGE_SIZES,
  DETAIL_IMAGE,
  MAX_IMAGE_BYTES,
  HOUR,
  weatherProductCatalog,
} from './products.js';
import {
  failure,
  observationTime,
  weatherImageBbox,
  weatherTileBounds,
} from './units.js';
import { createLimiter } from './limiter.js';
import { createUpstream } from './upstream.js';
import { createTileStore } from './tile-store.js';
import { createWeatherSource } from './source.js';

export function createWeatherService({
  fetchImpl = fetch,
  now = () => Date.now(),
  timeoutMs = 12_000,
} = {}) {
  const limiter = createLimiter({ timeoutMs });
  const { upstream } = createUpstream({ fetchImpl });
  const source = createWeatherSource({
    shared: limiter.shared,
    hasOperation: limiter.has,
    upstream,
    now,
  });
  const tiles = createTileStore({ now });
  const tileFailures = new Map();

  /** Valide la forme de la demande avant toute lecture amont. */
  function prepare({
    product,
    pathname,
    size: rawSize,
    bbox: rawBbox,
    coords,
  }) {
    const wholeImage = pathname === '/image';
    const detailBox = wholeImage ? weatherImageBbox(rawBbox) : null;
    const largest = detailBox ? DETAIL_IMAGE : PRODUCTS[product].image;
    const size =
      rawSize ?? (wholeImage ? `${largest.width}x${largest.height}` : '256');
    if (
      wholeImage
        ? !IMAGE_SIZES.includes(size) ||
          Number.parseInt(size, 10) > largest.width
        : !['256', '512', '1024'].includes(size)
    )
      throw failure(
        wholeImage ? 'invalid_weather_image_size' : 'invalid_weather_tile_size',
        400,
      );
    const resolvedCoords = wholeImage ? null : coords;
    if (
      resolvedCoords?.some((value) => !/^(?:0|[1-9]\d{0,2})$/.test(value ?? ''))
    )
      throw failure('invalid_weather_tile', 400);
    const tileBounds = resolvedCoords
      ? weatherTileBounds(...resolvedCoords.map(Number))
      : null;
    return { wholeImage, detailBox, size, coords: resolvedCoords, tileBounds };
  }

  async function manifest({ product, pathname, size, bbox, coords, signal }) {
    prepare({ product, pathname, size, bbox, coords });
    try {
      const value = await source.getMetadata(product, signal);
      signal.throwIfAborted();
      return source.describe(product, value);
    } catch (error) {
      if (signal.aborted) return null;
      if (error.status === 429) throw error;
      return source.describe(product, null);
    }
  }

  async function image({
    product,
    pathname,
    size: rawSize,
    bbox: rawBbox,
    coords,
    time,
    signal,
  }) {
    const {
      wholeImage,
      detailBox,
      size,
      coords: resolvedCoords,
      tileBounds,
    } = prepare({
      product,
      pathname,
      size: rawSize,
      bbox: rawBbox,
      coords,
    });
    if (!time || observationTime(time) !== time)
      throw failure('invalid_weather_time', 400);
    const value = await source.getMetadata(product, signal);
    signal.throwIfAborted();
    if (
      !value.allowedTimes.includes(time) ||
      now() - Date.parse(time) > 24 * HOUR
    )
      throw failure('unknown_weather_time', 400);
    if (
      detailBox &&
      (detailBox[0] < value.bounds.west ||
        detailBox[1] < value.bounds.south ||
        detailBox[2] > value.bounds.east ||
        detailBox[3] > value.bounds.north)
    )
      throw failure('invalid_weather_bbox', 400);
    // A single advertised extent keeps NOAA's global reflectance contrast
    // consistent across the image; independently normalized tiles create seams.
    const bbox =
      detailBox ??
      (wholeImage
        ? [
            value.bounds.west,
            value.bounds.south,
            value.bounds.east,
            value.bounds.north,
          ]
        : tileBounds);
    const [width, height] = wholeImage
      ? size.split('x').map(Number)
      : [Number(size), Number(size)];
    const imageShape = {
      width,
      height,
      maxBytes: wholeImage
        ? MAX_IMAGE_BYTES
        : Math.max(1024 * 1024, width ** 2 * 4 + 65_536),
    };
    // NOAA WMS capabilities advertise no MaxWidth/MaxHeight. One GetMap
    // returns a whole 4096×2048 extent or window, or a 1024 px tile, without
    // composition. Images are keyed by product, time, size and bbox.
    const key = `${product}:${time}:${wholeImage ? `image:${size}:${bbox.join(',')}` : `tile:${size}:${resolvedCoords.join('/')}`}`;
    const cached = tiles.peek(key);
    if (cached && now() - cached.at <= 24 * HOUR) {
      tiles.touch(key);
      return cached.bytes;
    }
    // Never ask nearestValue=1 WMS to silently replace an expired frame.
    if (value.stale) throw failure('weather_metadata_stale');
    if (now() - (tileFailures.get(key) ?? -Infinity) < 30_000)
      throw failure('weather_upstream_unavailable');
    const spec = PRODUCTS[product];
    const upstreamUrl = new URL(`${BASE}${spec.service}/ows`);
    upstreamUrl.search = new URLSearchParams({
      service: 'WMS',
      version: '1.1.1',
      request: 'GetMap',
      layers: spec.layer,
      styles: spec.style,
      srs: 'EPSG:4326',
      bbox: bbox.join(','),
      width: String(imageShape.width),
      height: String(imageShape.height),
      format: 'image/png',
      transparent: 'true',
      time,
    }).toString();
    try {
      const bytes = await limiter.shared(
        `image:${key}`,
        (signal) => upstream(upstreamUrl.href, signal, imageShape),
        signal,
      );
      tiles.remember(key, bytes);
      return bytes;
    } catch (error) {
      if (!signal.aborted && error.status !== 429) {
        tileFailures.delete(key);
        tileFailures.set(key, now());
        while (tileFailures.size > 128)
          tileFailures.delete(tileFailures.keys().next().value);
      }
      throw error;
    }
  }

  /** Le catalogue déclaré : aucune lecture amont, aucune métadonnée. */
  function products() {
    return weatherProductCatalog();
  }

  return { manifest, image, products };
}
