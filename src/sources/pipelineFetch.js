/**
 * Route the layer sources' same-origin `/api/...` reads through the pipeline
 * gateway. The pipeline owns the allowlist (`services/pipeline/providers.mjs`);
 * this module only rewrites the prefixes the app already uses. Unknown paths,
 * the pipeline's own routes and non-relative URLs pass through untouched.
 */

export const PIPELINE_PROVIDER_PREFIXES = Object.freeze([
  'news',
  'flights',
  'adsbdb',
  'military',
  'vessels',
  'cctv',
  'radio',
  'transit',
  'rail',
  'gbfs',
  'tomtom',
  'weather',
  'weather-effects',
  'wind',
  'cyclones',
  'fire-perimeters',
  'firms',
  'drone-airspace',
  'shipwrecks',
  'military-installations',
  'celestrak',
  'celestrak-satcat',
  'launches',
  'gnss-integrity',
  'mapillary',
  'inaturalist',
  'acartia',
  'ghostmaps',
  'overpass',
  'osm',
  'google',
  'route',
  'geocode',
  'terrain',
  'regional-brief',
  'local-receivers',
  'intel',
  'platform',
]);

const PROVIDERS = new Set(PIPELINE_PROVIDER_PREFIXES);

/** The gateway path for one same-origin API URL, or null to leave it alone. */
export function pipelineApiPath(input) {
  const raw = String(input || '');
  if (!raw.startsWith('/api/')) return null;
  const queryAt = raw.indexOf('?');
  const pathname = queryAt === -1 ? raw : raw.slice(0, queryAt);
  const search = queryAt === -1 ? '' : raw.slice(queryAt + 1);
  const parts = pathname.split('/').filter(Boolean);
  const prefix = parts[1];
  if (!prefix || prefix === 'pipeline') return null;
  const rest = parts.length > 2 ? `/${parts.slice(2).join('/')}` : '';
  if (prefix === 'macro' || prefix === 'businesses')
    return `/api/pipeline/${prefix}${rest}${search ? `?${search}` : ''}`;
  if (!PROVIDERS.has(prefix)) return null;
  return `/api/pipeline/provider/${prefix}${rest}${search ? `?${search}` : ''}`;
}

function sameOriginPath(url) {
  const origin = globalThis.location?.origin;
  if (!origin) return null;
  try {
    const parsed = new URL(String(url), origin);
    if (parsed.origin !== origin) return null;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

/**
 * A fetch that keeps the existing same-origin contract but routes known
 * source families through the pipeline. A Request keeps its method and body.
 */
export function createPipelineFetch(
  fetchImpl = (...args) => globalThis.fetch(...args),
) {
  return function pipelineFetch(input, init) {
    if (input instanceof Request) {
      const path = sameOriginPath(input.url);
      const rewritten = path ? pipelineApiPath(path) : null;
      return fetchImpl(
        rewritten ? new Request(new URL(rewritten, input.url), input) : input,
        init,
      );
    }
    const raw = String(input || '');
    if (raw.startsWith('/api/')) {
      const rewritten = pipelineApiPath(raw);
      return fetchImpl(rewritten || raw, init);
    }
    const path = sameOriginPath(raw);
    const rewritten = path ? pipelineApiPath(path) : null;
    return fetchImpl(rewritten || raw, init);
  };
}
