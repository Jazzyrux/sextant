/**
 * Autonomous source discovery over open-data catalogues.
 *
 * The bulk catalogue is curated. This module does the other half: it asks the
 * CKAN portals themselves what they publish about companies, normalizes the
 * answers, deduplicates them, and keeps the candidates that actually expose an
 * https resource. No language model is involved, so it can run on a schedule
 * with no key and no prompt budget.
 *
 * A discovered dataset is a *lead*, not a source: `probeDiscovered` checks the
 * resource, and a human promotes it into `bulkDirectories.js`. That review step
 * is deliberate — a metadata match is not a licence.
 */

export const CKAN_PORTALS = Object.freeze([
  {
    id: 'au',
    label: 'data.gov.au',
    url: 'https://data.gov.au/data/api/3/action/package_search',
  },
  {
    id: 'ca',
    label: 'open.canada.ca',
    url: 'https://open.canada.ca/data/api/3/action/package_search',
  },
  {
    id: 'uk',
    label: 'data.gov.uk',
    url: 'https://data.gov.uk/api/3/action/package_search',
  },
  {
    id: 'ua',
    label: 'data.gov.ua',
    url: 'https://data.gov.ua/api/3/action/package_search',
  },
  {
    id: 'hk',
    label: 'data.gov.hk',
    url: 'https://data.gov.hk/en-data/api/3/action/package_search',
  },
  {
    id: 'il',
    label: 'data.gov.il',
    url: 'https://data.gov.il/api/3/action/package_search',
  },
  {
    id: 'cl',
    label: 'datos.gob.cl',
    url: 'https://datos.gob.cl/api/3/action/package_search',
  },
  {
    id: 'ie',
    label: 'data.gov.ie',
    url: 'https://data.gov.ie/api/3/action/package_search',
  },
]);

export const DISCOVERY_TERMS = Object.freeze([
  'company register',
  'business register',
  'companies register',
  'enterprise register',
]);

const RELEVANT =
  /\b(company|companies|business|enterprise|corporat\w*|firm)\b[\s\S]{0,80}\b(register|registry|dataset|data|directory)\b|\b(register|registry)\b[\s\S]{0,80}\b(company|business|enterprise)\b|\basic\b/i;

function https(value) {
  return typeof value === 'string' && value.startsWith('https://');
}

/** Normalize one CKAN `package_search` payload into candidate datasets. */
export function parseCkanResults(payload, portal) {
  const results = payload?.result?.results;
  if (!Array.isArray(results)) return [];
  return results
    .map((dataset) => {
      const title = String(dataset.title || dataset.name || '').trim();
      if (!title || !RELEVANT.test(title)) return null;
      const resources = (dataset.resources || [])
        .filter((resource) => https(resource.url))
        .map((resource) => ({
          name: resource.name || resource.description || null,
          format: resource.format || null,
          url: resource.url,
          size: resource.size || null,
        }));
      if (!resources.length) return null;
      return {
        portal: portal.id,
        portalLabel: portal.label,
        title,
        name: dataset.name || null,
        url:
          dataset.url ||
          `https://${new URL(portal.url).host}/dataset/${dataset.name || ''}`,
        licence: dataset.license_title || dataset.license_id || null,
        organization:
          dataset.organization?.title || dataset.organization?.name || null,
        tags: (dataset.tags || []).map((tag) => tag.name).filter(Boolean),
        resources,
        score: (RELEVANT.test(title) ? 2 : 0) + (dataset.license_title ? 1 : 0),
      };
    })
    .filter(Boolean);
}

/** Stable key for de-duplication across portals and repeated terms. */
export function candidateKey(candidate) {
  return `${candidate.portal}:${candidate.name || candidate.title}`
    .toLowerCase()
    .replace(/\s+/g, '-');
}

/** Query every portal/term pair and merge the answers. */
export async function discoverSources({
  portals = CKAN_PORTALS,
  terms = DISCOVERY_TERMS,
  rows = 10,
  fetchImpl = fetch,
  timeoutMs = 20_000,
} = {}) {
  const found = new Map();
  const errors = [];
  for (const portal of portals) {
    for (const term of terms) {
      const url = `${portal.url}?q=${encodeURIComponent(term)}&rows=${rows}`;
      try {
        const response = await fetchImpl(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Sextant/1.0 (source discovery; contact@sextant.app)',
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          errors.push({ portal: portal.id, term, status: response.status });
          continue;
        }
        const body = await response.json();
        for (const candidate of parseCkanResults(body, portal)) {
          const key = candidateKey(candidate);
          const previous = found.get(key);
          if (
            !previous ||
            candidate.resources.length > previous.resources.length
          )
            found.set(key, { ...candidate, matchedTerms: [term] });
          else if (!previous.matchedTerms.includes(term))
            previous.matchedTerms.push(term);
        }
      } catch (error) {
        errors.push({
          portal: portal.id,
          term,
          error: String(error.message || error).slice(0, 160),
        });
      }
    }
  }
  const candidates = [...found.values()].sort(
    (a, b) => b.score - a.score || a.title.localeCompare(b.title),
  );
  return {
    discoveredAt: new Date().toISOString(),
    portals: portals.length,
    terms: terms.length,
    candidates,
    errors,
  };
}

/** Check the first https resource of a candidate; returns a probe, not a verdict. */
export async function probeDiscovered(
  candidate,
  { fetchImpl = fetch, timeoutMs = 15_000 } = {},
) {
  const resource = candidate.resources?.[0];
  if (!resource)
    return { ...candidate, probe: { ok: false, error: 'no https resource' } };
  try {
    const response = await fetchImpl(resource.url, {
      method: 'HEAD',
      redirect: 'follow',
      headers: {
        Accept: '*/*',
        'User-Agent': 'Sextant/1.0 (source discovery; contact@sextant.app)',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return {
      ...candidate,
      probe: {
        ok: response.ok,
        status: response.status,
        contentType: response.headers.get('content-type'),
        bytes: Number(response.headers.get('content-length')) || null,
      },
    };
  } catch (error) {
    return {
      ...candidate,
      probe: {
        ok: false,
        status: null,
        error: String(error.message || error).slice(0, 160),
      },
    };
  }
}
