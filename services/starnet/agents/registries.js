import { SECTOR_VOCABULARY, inferSector, sectorOf } from './sectors.js';

/**
 * Registry adapters for Agent 1.
 *
 * Each adapter turns one public registry into the same company shape the store
 * accepts, and declares whether it needs a credential. The default path is
 * keyless: OpenStreetMap for physical businesses anywhere, GLEIF for legal
 * entities in every LEI jurisdiction, and the French open company directory.
 * Paid or keyed registries stay optional and simply do not run when their key
 * is absent — availability is reported, never guessed.
 */

/**
 * Overpass endpoints tried in order. An operator-configured endpoint wins
 * (`GEV_BUSINESS_OVERPASS_URL`, or the first `OVERPASS_UPSTREAMS` entry the
 * map's own proxy uses); the public instance is only a last-resort default for
 * the background harvester, which is paced and never driven by a page load.
 */
function overpassUpstreams() {
  const configured = [
    process.env.GEV_BUSINESS_OVERPASS_URL,
    ...String(process.env.OVERPASS_UPSTREAMS || '').split(','),
  ]
    .map((value) => String(value || '').trim())
    .filter((value) => /^https?:\/\//.test(value));
  // Public mirrors, tried in order after any operator-configured endpoint. The
  // main instance answers 406 to some hosts and mirrors differ in uptime, so a
  // country-wide harvester needs more than one address rather than a queue that
  // stalls on the first refusal. A regional extract (overpass.osm.ch serves a
  // Switzerland-only database) is not a mirror: it answers 200 with zero
  // elements for the rest of the world, which reads as "no company here".
  const mirrors = [
    // `overpass-api.de`, `kumi` et `private.coffee` ont répondu 502/timeout
    // depuis cet hôte ; `maps.mail.ru` sert la même API et répond. Les
    // endpoints configurés restent prioritaires.
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ];
  const list = [...new Set([...configured, ...mirrors])];
  // Whichever instance answered last is tried first next time: a network that
  // reaches one mirror and not the others should not pay a timeout per call.
  return preferredUpstream && list.includes(preferredUpstream)
    ? [preferredUpstream, ...list.filter((url) => url !== preferredUpstream)]
    : list;
}

let preferredUpstream = null;

/**
 * Overpass refuses a case-insensitive flag on an equality selector:
 * `["office"="it",i]` is a 400 for the whole query, which is why every tech,
 * industry or finance harvest failed with `Overpass HTTP 400`. An equality that
 * asks for `i` becomes a case-insensitive value regex; the existence form
 * `[shop,i]` simply drops the flag.
 */
export function normalizeOsmSelector(selector) {
  const text = String(selector || '').trim();
  const existence = /^\[\s*"?([A-Za-z_:]+)"?\s*,\s*i\s*\]$/.exec(text);
  if (existence) return `[${existence[1]}]`;
  const equality = /^\[\s*"([^"]+)"\s*=\s*"([^"]*)"\s*,\s*i\s*\]$/.exec(text);
  if (equality) {
    const value = equality[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return `["${equality[1]}"~"^${value}$",i]`;
  }
  return text;
}
const USER_AGENT =
  'Sextant business intelligence (https://github.com/bilawalsidhu/gods-eye-view)';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function clean(value, max = 400) {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.slice(0, max);
}

/** A coordinate from a registry field that may be a number or a string. */
function coordinate(value) {
  const numeric =
    typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isFinite(numeric) ? numeric : null;
}

function firstTag(tags, keys) {
  for (const key of keys) {
    const value = clean(tags?.[key]);
    if (value) return value;
  }
  return null;
}

/** Reject strings that could break out of an Overpass regex literal. */
function overpassRegex(text) {
  return String(text)
    .replace(/[\\"[\]]/g, '')
    .slice(0, 60);
}

export const REGISTRIES = Object.freeze([
  {
    id: 'osm',
    label: 'OpenStreetMap (commerces et lieux, monde)',
    coverage: 'Monde',
    keyless: true,
    available: () => true,
    provides: ['adresse', 'téléphone', 'site web', 'horaires', 'coordonnées'],
  },
  {
    id: 'gleif',
    label: 'GLEIF — LEI (entités légales, ~200 juridictions)',
    coverage: 'Monde',
    keyless: true,
    available: () => true,
    provides: [
      'dénomination légale',
      'adresse légale',
      'statut',
      'identifiant',
    ],
  },
  {
    id: 'annuaire',
    label: 'Annuaire des entreprises (France)',
    coverage: 'France',
    keyless: true,
    available: () => true,
    provides: ['SIREN/SIRET', 'siège', 'effectif', 'dirigeants', 'NAF'],
  },
  {
    id: 'brreg',
    label: 'Enhetsregisteret (Norvège)',
    coverage: 'Norvège',
    keyless: true,
    available: () => true,
    provides: [
      'organisasjonsnummer',
      'adresse',
      'NACE',
      'effectif',
      'site web',
    ],
  },
  {
    id: 'prh',
    label: 'YTJ / PRH (Finlande)',
    coverage: 'Finlande',
    keyless: true,
    available: () => true,
    provides: ['business ID', 'dénomination', 'adresse', 'code d’activité'],
  },
  {
    id: 'ares',
    label: 'ARES (Tchéquie)',
    coverage: 'Tchéquie',
    keyless: true,
    available: () => true,
    provides: ['IČO', 'dénomination', 'adresse', 'forme juridique', 'NACE'],
  },
  {
    id: 'brasilapi',
    label: 'BrasilAPI — CNPJ (Brésil)',
    coverage: 'Brésil',
    keyless: true,
    available: () => true,
    provides: ['CNPJ', 'raison sociale', 'adresse', 'CNAE', 'dirigeants'],
  },
  {
    id: 'sec',
    label: 'SEC EDGAR (sociétés cotées US)',
    coverage: 'États-Unis',
    keyless: true,
    available: () => true,
    provides: ['CIK', 'ticker', 'dénomination', 'SIC'],
  },
  {
    id: 'opencorporates',
    label: 'OpenCorporates (compagnies, monde)',
    coverage: 'Monde',
    keyless: false,
    keyEnv: 'OPENCORPORATES_API_KEY',
    available: () => Boolean(process.env.OPENCORPORATES_API_KEY),
    provides: ['immatriculation', 'adresse', 'statut', 'juridiction'],
  },
  {
    id: 'companieshouse',
    label: 'Companies House (Royaume-Uni)',
    coverage: 'Royaume-Uni',
    keyless: false,
    keyEnv: 'COMPANIES_HOUSE_API_KEY',
    available: () => Boolean(process.env.COMPANIES_HOUSE_API_KEY),
    provides: ['immatriculation', 'siège', 'statut', 'code d’activité'],
  },
]);

export function registryAvailability() {
  return REGISTRIES.map(({ available, ...registry }) => ({
    ...registry,
    available: Boolean(available()),
  }));
}

/**
 * Physical businesses from OpenStreetMap. `sector` picks the tag selectors;
 * `query` adds a name filter so "chocolatier" also finds shops tagged only by
 * name in places where the shop tag is generic.
 */
export async function searchOsm({
  lat,
  lon,
  radiusKm = 10,
  sector = 'other',
  query = '',
  limit = 120,
  signal,
} = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon))
    return {
      companies: [],
      note: 'Un point de recherche est nécessaire (lat/lon).',
    };
  const radius = Math.max(
    200,
    Math.min(Math.round(Number(radiusKm) || 10), 40) * 1000,
  );
  const selectors = (
    SECTOR_VOCABULARY[sector]?.osm?.length
      ? SECTOR_VOCABULARY[sector].osm
      : ['["shop",i]', '["office",i]']
  ).map(normalizeOsmSelector);
  const parts = selectors.map(
    (selector) => `  nwr(around:${radius},${lat},${lon})${selector};`,
  );
  if (query)
    parts.push(
      `  nwr(around:${radius},${lat},${lon})["name"~"${overpassRegex(query)}",i];`,
    );
  const body = `[out:json][timeout:25];\n(\n${parts.join('\n')}\n);\nout center tags ${Math.min(
    Math.max(Number(limit) || 120, 1),
    400,
  )};`;
  let response = null;
  let lastError = null;
  let tried = 0;
  for (const endpoint of overpassUpstreams()) {
    tried += 1;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        body: `data=${encodeURIComponent(body)}`,
        // Three mirrors in a row: a 35 s timeout per mirror kept one harvest
        // tick stuck for almost two minutes on a host that was simply down.
        signal: signal ?? AbortSignal.timeout(15_000),
      });
      if (response.ok) {
        preferredUpstream = endpoint;
        break;
      }
      lastError = Object.assign(new Error(`Overpass HTTP ${response.status}`), {
        code: 'UPSTREAM',
        status: response.status,
      });
      response = null;
    } catch (error) {
      // Some fetch errors expose `code` as a getter-only property; never mutate
      // the caught error, or the retry path itself throws a TypeError.
      lastError = Object.assign(new Error(String(error?.message || error)), {
        code: error?.code || 'UPSTREAM',
        cause: error,
      });
    }
  }
  let usedFallback = false;
  if (!response) {
    // Une requête `amenity` dense (restaurants de Paris) peut dépasser le
    // délai de tous les miroirs alors que la source répond pour les commerces.
    // Un repli borné sur les commerces et bureaux voisins rend la tâche utile
    // au lieu de condamner toute la source OSM ; le résultat reste partiel.
    const fallbackRadius = Math.min(radius, 800);
    const fallbackLimit = Math.max(1, Math.min(Number(limit) || 100, 100));
    const fallbackBody = `[out:json][timeout:20];\n(\n  nwr(around:${fallbackRadius},${lat},${lon})["name"]["shop"];\n  nwr(around:${fallbackRadius},${lat},${lon})["name"]["office"];\n);\nout center tags ${fallbackLimit};`;
    for (const endpoint of overpassUpstreams()) {
      try {
        const fallback = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': USER_AGENT,
            Accept: 'application/json',
          },
          body: `data=${encodeURIComponent(fallbackBody)}`,
          signal: AbortSignal.timeout(10_000),
        });
        if (fallback.ok) {
          response = fallback;
          preferredUpstream = endpoint;
          usedFallback = true;
          break;
        }
      } catch {
        // The original error below still names the primary failure.
      }
    }
  }
  if (!response) {
    // One French sentence with the cause, instead of "fetch failed" reaching
    // the panel: the harvest line has to say whether the network, the mirrors
    // or the query is the problem.
    const status = lastError?.status;
    const cause = String(lastError?.message || '');
    const detail = status
      ? `HTTP ${status} sur ${tried} miroirs`
      : /abort|timeout/i.test(cause)
        ? `délai dépassé sur ${tried} miroirs`
        : `aucun des ${tried} miroirs ne répond`;
    throw Object.assign(new Error(`Overpass injoignable — ${detail}`), {
      code: 'UPSTREAM',
      status,
      cause: lastError,
    });
  }
  const payload = await response.json();
  const elements = Array.isArray(payload?.elements) ? payload.elements : [];
  return {
    companies: elements
      .map((element) => osmCompany(element, sector, query))
      .filter(Boolean),
    note: usedFallback
      ? 'Repli OSM borné : commerces et bureaux voisins, secteur d’origine en timeout.'
      : null,
  };
}

function osmCompany(element, fallbackSector, query) {
  const tags = element.tags || {};
  const name = clean(tags.name || tags['name:fr'] || tags['name:en'], 300);
  if (!name) return null;
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  const text = `${name} ${tags.shop || ''} ${tags.craft || ''} ${tags.amenity || ''} ${tags.office || ''} ${query || ''}`;
  const inferred = inferSector(text, fallbackSector);
  const address = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:postcode'],
    tags['addr:city'],
  ]
    .filter(Boolean)
    .join(' ');
  const website = firstTag(tags, ['website', 'contact:website', 'url']);
  return {
    source: 'osm',
    sourceId: `${element.type}/${element.id}`,
    registry: 'OpenStreetMap',
    registryUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
    name,
    legalName: null,
    country: clean(tags['addr:country'], 3)?.toUpperCase() || null,
    city: clean(tags['addr:city'], 160),
    postalCode: clean(tags['addr:postcode'], 24),
    address: clean(address, 400),
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    sector: inferred.sector,
    subsector: inferred.subsector,
    industry: clean(
      [tags.shop, tags.craft, tags.amenity, tags.office]
        .filter(Boolean)
        .join(' · '),
      160,
    ),
    products: clean(tags.product || tags['product:fr'], 600),
    services: clean(
      [tags.cuisine, tags.craft, tags.service].filter(Boolean).join(', '),
      600,
    ),
    website: website ? normalizeWebsite(website) : null,
    phone: firstTag(tags, ['phone', 'contact:phone', 'contact:mobile']),
    email: firstTag(tags, ['email', 'contact:email']),
    description: clean(tags.description, 800),
    openingHours: clean(tags.opening_hours, 300),
    employees: null,
    enrichment: 'osm',
  };
}

/** GLEIF legal entities, keyless and worldwide. */
export async function searchGleif({
  query,
  country = null,
  page = 0,
  limit = 50,
  signal,
} = {}) {
  const name = clean(query, 120);
  // A country filter alone is a valid GLEIF query: that is what turns a name
  // search of 25 rows into the register itself (tens of thousands per country).
  if (!name && !country)
    return {
      companies: [],
      note: 'Un nom, un secteur ou un pays est nécessaire.',
    };
  const size = Math.max(1, Math.min(Number(limit) || 50, 200));
  const params = new URLSearchParams({
    'page[size]': String(size),
    'page[number]': String(Math.max(1, Number(page) || 1)),
  });
  if (name) params.set('filter[entity.legalName]', name);
  if (country) params.set('filter[entity.legalAddress.country]', country);
  const response = await fetch(
    `https://api.gleif.org/api/v1/lei-records?${params}`,
    {
      headers: { Accept: 'application/vnd.api+json', 'User-Agent': USER_AGENT },
      signal: signal ?? AbortSignal.timeout(20_000),
    },
  );
  if (!response.ok)
    throw Object.assign(new Error(`GLEIF HTTP ${response.status}`), {
      code: 'UPSTREAM',
      status: response.status,
    });
  const payload = await response.json();
  const records = Array.isArray(payload?.data) ? payload.data : [];
  const total = Number(payload?.meta?.pagination?.total);
  return {
    companies: records.map((record) => gleifCompany(record)).filter(Boolean),
    note: null,
    total: Number.isFinite(total) ? total : null,
    nextPage: records.length >= size ? { page: (Number(page) || 1) + 1 } : null,
  };
}

function gleifCompany(record) {
  const entity = record?.attributes?.entity || {};
  const name = clean(entity.legalName?.name, 400);
  if (!name) return null;
  const address = entity.legalAddress || {};
  const headquarters = entity.headquartersAddress || address;
  const inferred = inferSector(
    `${name} ${entity.legalForm?.id || ''}`,
    'other',
  );
  return {
    source: 'gleif',
    sourceId: clean(record.id, 120),
    registry: 'GLEIF LEI',
    registryUrl: `https://search.gleif.org/#/record/${encodeURIComponent(record.id || '')}`,
    name,
    legalName: name,
    country: clean(address.country, 3)?.toUpperCase() || null,
    region: clean(address.region, 160),
    city: clean(address.city, 160),
    postalCode: clean(address.postalCode, 24),
    address: clean((address.addressLines || []).join(' '), 400),
    lat: null,
    lon: null,
    sector: inferred.sector,
    subsector: inferred.subsector,
    industry: clean(entity.legalForm?.id, 120),
    website: null,
    employees: null,
    founded: Number.isFinite(Date.parse(entity.creationDate))
      ? new Date(entity.creationDate).getUTCFullYear()
      : null,
    description: `Entité légale enregistrée (${entity.status || 'statut inconnu'}), juridiction ${entity.jurisdiction || address.country || '?'}`,
    enrichment: 'gleif',
    evidence: {
      lei: clean(record.id, 120),
      status: entity.status || null,
      jurisdiction: entity.jurisdiction || null,
      registeredAs: entity.registeredAs || null,
      headquartersCity: headquarters.city || null,
    },
  };
}

/** French open company directory: legal units with address, staff band, officers. */
export async function searchAnnuaire({
  query,
  postalCode = null,
  department = null,
  limit = 25,
  signal,
} = {}) {
  const text = clean(query, 120);
  if (!text)
    return { companies: [], note: 'Un nom ou un secteur est nécessaire.' };
  const params = new URLSearchParams({
    q: text,
    per_page: String(Math.max(1, Math.min(Number(limit) || 25, 25))),
  });
  if (postalCode) params.set('code_postal', String(postalCode).slice(0, 10));
  // A two-digit department is not a postal code: the API rejects it with 400.
  if (department) params.set('departement', String(department).slice(0, 3));
  const response = await fetch(
    `https://recherche-entreprises.api.gouv.fr/search?${params}`,
    {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: signal ?? AbortSignal.timeout(20_000),
    },
  );
  if (!response.ok)
    throw Object.assign(new Error(`Annuaire HTTP ${response.status}`), {
      code: 'UPSTREAM',
      status: response.status,
    });
  const payload = await response.json();
  const results = Array.isArray(payload?.results) ? payload.results : [];
  return {
    companies: results.map((result) => annuaireCompany(result)).filter(Boolean),
    note: null,
  };
}

/** INSEE staff bands, lower bound; the band itself is kept verbatim. */
const STAFF_BANDS = Object.freeze({
  '00': 0,
  '01': 1,
  '02': 3,
  '03': 6,
  11: 10,
  12: 20,
  21: 50,
  22: 100,
  31: 200,
  32: 250,
  41: 500,
  42: 1000,
  51: 2000,
  52: 5000,
  53: 10000,
});

function annuaireCompany(result) {
  const name = clean(result?.nom_complet || result?.nom_raison_sociale, 400);
  if (!name) return null;
  const siege = result.siege || {};
  const inferred = inferSector(
    `${name} ${result.section_activite_principale || ''} ${siege.activite_principale || ''} ${result.libelle_activite_principale || ''}`,
    'other',
  );
  const director = Array.isArray(result.dirigeants)
    ? result.dirigeants
        .slice(0, 3)
        .map((person) =>
          clean(
            [person.prenoms, person.nom, person.qualite]
              .filter(Boolean)
              .join(' '),
            160,
          ),
        )
        .filter(Boolean)
        .join(' · ')
    : null;
  const band = clean(
    result.tranche_effectif_salarie || siege.tranche_effectif_salarie,
    8,
  );
  return {
    source: 'annuaire',
    sourceId: clean(siege.siret || result.siren, 40),
    registry: 'Annuaire des entreprises (data.gouv.fr)',
    registryUrl: result.siren
      ? `https://annuaire-entreprises.data.gouv.fr/entreprise/${encodeURIComponent(result.siren)}`
      : null,
    name,
    legalName: clean(result.nom_raison_sociale || name, 400),
    country: 'FR',
    city: clean(siege.libelle_commune, 160),
    postalCode: clean(siege.code_postal, 12),
    address: clean(siege.adresse, 400),
    // The directory returns coordinates as strings on some records.
    lat: coordinate(siege.latitude),
    lon: coordinate(siege.longitude),
    sector: inferred.sector,
    subsector: inferred.subsector,
    industry: clean(
      [result.section_activite_principale, result.libelle_activite_principale]
        .filter(Boolean)
        .join(' · '),
      200,
    ),
    employees: band ? (STAFF_BANDS[band] ?? null) : null,
    employeesBand: band,
    founded: Number.isFinite(Date.parse(result.date_creation))
      ? new Date(result.date_creation).getUTCFullYear()
      : null,
    director,
    website: null,
    description: clean(result.libelle_activite_principale, 600),
    enrichment: 'annuaire',
    evidence: {
      siren: clean(result.siren, 20),
      siret: clean(siege.siret, 24),
      naf: clean(siege.activite_principale, 20),
      staffBand: band,
      natureJuridique: clean(result.nature_juridique, 20),
    },
  };
}

/** OpenCorporates, when the operator configured a token. */
export async function searchOpenCorporates({
  query,
  jurisdiction = null,
  limit = 30,
} = {}) {
  const token = process.env.OPENCORPORATES_API_KEY;
  if (!token) return { companies: [], note: 'OPENCORPORATES_API_KEY absent.' };
  const params = new URLSearchParams({
    q: clean(query, 120) || '',
    per_page: String(Math.max(1, Math.min(Number(limit) || 30, 100))),
    api_token: token,
  });
  if (jurisdiction) params.set('jurisdiction_code', jurisdiction);
  const response = await fetch(
    `https://api.opencorporates.com/v0.4/companies/search?${params}`,
    {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!response.ok)
    throw Object.assign(new Error(`OpenCorporates HTTP ${response.status}`), {
      code: 'UPSTREAM',
      status: response.status,
    });
  const payload = await response.json();
  const results = payload?.results?.companies || [];
  return {
    companies: results
      .map(({ company }) => {
        const name = clean(company?.name, 400);
        if (!name) return null;
        return {
          source: 'opencorporates',
          sourceId: clean(company.company_number, 80),
          registry: `OpenCorporates (${company.jurisdiction_code || '?'})`,
          registryUrl: company.opencorporates_url || null,
          name,
          country:
            clean(company.jurisdiction_code, 12)?.slice(0, 2).toUpperCase() ||
            null,
          city: clean(company.registered_address_in_full, 400),
          address: clean(company.registered_address_in_full, 400),
          sector: inferSector(name, 'other').sector,
          website: null,
          enrichment: 'opencorporates',
          evidence: { jurisdiction: company.jurisdiction_code || null },
        };
      })
      .filter(Boolean),
    note: null,
  };
}

/** UK Companies House, when the operator configured a key. */
export async function searchCompaniesHouse({ query, limit = 40 } = {}) {
  const key = process.env.COMPANIES_HOUSE_API_KEY;
  if (!key) return { companies: [], note: 'COMPANIES_HOUSE_API_KEY absent.' };
  const params = new URLSearchParams({
    q: clean(query, 120) || '',
    items_per_page: String(Math.max(1, Math.min(Number(limit) || 40, 100))),
  });
  const response = await fetch(
    `https://api.company-information.service.gov.uk/search/companies?${params}`,
    {
      headers: {
        Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`,
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!response.ok)
    throw Object.assign(new Error(`Companies House HTTP ${response.status}`), {
      code: 'UPSTREAM',
      status: response.status,
    });
  const payload = await response.json();
  const items = Array.isArray(payload?.items) ? payload.items : [];
  return {
    companies: items
      .map((item) => {
        const name = clean(item?.title, 400);
        if (!name) return null;
        return {
          source: 'companieshouse',
          sourceId: clean(item.company_number, 40),
          registry: 'Companies House (UK)',
          registryUrl: item.company_number
            ? `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(item.company_number)}`
            : null,
          name,
          country: 'GB',
          city: clean(item.address_snippet, 300),
          address: clean(item.address_snippet, 400),
          sector: inferSector(
            `${name} ${(item.snippet || '').slice(0, 200)}`,
            'other',
          ).sector,
          website: null,
          description: clean(item.snippet, 400),
          enrichment: 'companieshouse',
          evidence: {
            status: item.company_status || null,
            kind: item.company_type || null,
          },
        };
      })
      .filter(Boolean),
    note: null,
  };
}

/** Year from a date string, for a `founded` column that stays comparable. */
function yearOf(value) {
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? new Date(stamp).getUTCFullYear() : null;
}

function descriptionOf(...parts) {
  return parts.filter(Boolean).join(' — ') || null;
}

/** One Enhetsregisteret entity, in the shape the book stores. */
export function brregCompany(entity) {
  const name = clean(entity?.navn, 400);
  if (!name) return null;
  const address = entity.forretningsadresse || entity.postadresse || {};
  const industry = entity.naeringskode1 || {};
  const inferred = inferSector(
    `${name} ${industry.beskrivelse || ''}`,
    'other',
  );
  return {
    source: 'brreg',
    sourceId: clean(entity.organisasjonsnummer, 40),
    registry: 'Enhetsregisteret (Brreg)',
    registryUrl: `https://virksomhet.brreg.no/nb/oppslag/enheter/${encodeURIComponent(entity.organisasjonsnummer || '')}`,
    name,
    legalName: name,
    country: 'NO',
    region: null,
    city: clean(address.poststed, 160),
    postalCode: clean(address.postnummer, 24),
    address: clean((address.adresse || []).join(' '), 400),
    lat: null,
    lon: null,
    sector: inferred.sector,
    subsector: inferred.subsector,
    industry: clean(industry.kode, 40),
    website: normalizeWebsite(entity.hjemmeside),
    phone: clean(entity.telefon, 60),
    email: clean(entity.epost, 160),
    employees: Number.isFinite(entity.antallAnsatte)
      ? Number(entity.antallAnsatte)
      : null,
    founded: yearOf(entity.stiftelsesdato),
    description:
      descriptionOf(
        entity.organisasjonsform?.beskrivelse,
        industry.beskrivelse,
      ) || 'Enhet enregistrée au Brønnøysundregistrene',
    enrichment: 'brreg',
    evidence: {
      organisasjonsnummer: clean(entity.organisasjonsnummer, 40),
      organisasjonsform: entity.organisasjonsform?.kode || null,
      registrertIForetaksregisteret: Boolean(
        entity.registrertIForetaksregisteret,
      ),
      naeringskode: industry.kode || null,
    },
  };
}

/** Norwegian entities by name, keyless. */
export async function searchBrreg({
  query,
  page = 0,
  limit = 25,
  bulk = false,
  signal,
} = {}) {
  const name = clean(query, 120);
  if (!name && !bulk) return { companies: [], note: 'Un nom est nécessaire.' };
  const size = Math.max(1, Math.min(Number(limit) || 25, 100));
  const params = new URLSearchParams({
    size: String(size),
    page: String(Math.max(0, Number(page) || 0)),
  });
  if (name) params.set('navn', name);
  const response = await fetch(
    `https://data.brreg.no/enhetsregisteret/api/enheter?${params}`,
    {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: signal ?? AbortSignal.timeout(20_000),
    },
  );
  if (!response.ok)
    throw Object.assign(new Error(`Brreg HTTP ${response.status}`), {
      code: 'UPSTREAM',
      status: response.status,
    });
  const payload = await response.json();
  const entities = payload?._embedded?.enheter || [];
  return {
    companies: entities.map(brregCompany).filter(Boolean),
    note: payload?.page?.totalElements === 0 ? 'Aucune entité à ce nom.' : null,
    total: Number(payload?.page?.totalElements) || null,
    nextPage:
      entities.length >= size ? { page: (Number(page) || 0) + 1 } : null,
  };
}

function prhLatestName(company) {
  const names = Array.isArray(company?.names) ? company.names : [];
  const primary = names.filter((entry) => entry.type === '1');
  const pool = primary.length ? primary : names;
  return [...pool].sort((left, right) =>
    String(right.registrationDate || '').localeCompare(
      String(left.registrationDate || ''),
    ),
  )[0]?.name;
}

/** One YTJ/PRH company, in the shape the book stores. */
export function prhCompany(company) {
  const name = clean(prhLatestName(company), 400);
  if (!name) return null;
  const id = clean(company.businessId?.value, 40);
  const addresses = Array.isArray(company.addresses) ? company.addresses : [];
  const address =
    addresses.find((entry) => entry.type === 1) || addresses[0] || {};
  const office =
    (address.postOffices || []).find((entry) => entry.languageCode === '1') ||
    (address.postOffices || [])[0] ||
    {};
  const line =
    (company.mainBusinessLine?.descriptions || []).find(
      (entry) => entry.languageCode === '3',
    ) ||
    (company.mainBusinessLine?.descriptions || [])[0] ||
    {};
  const form = (company.companyForms || [])[0] || {};
  const formLabel =
    (form.descriptions || []).find((entry) => entry.languageCode === '3') ||
    (form.descriptions || [])[0] ||
    {};
  const inferred = inferSector(`${name} ${line.description || ''}`, 'other');
  return {
    source: 'prh',
    sourceId: id,
    registry: 'YTJ / PRH',
    registryUrl: `https://tietopalvelu.ytj.fi/yritys/${encodeURIComponent(id || '')}`,
    name,
    legalName: name,
    country: 'FI',
    region: null,
    city: clean(office.city, 160),
    postalCode: clean(address.postCode, 24),
    address: clean(
      [address.street, address.buildingNumber].filter(Boolean).join(' '),
      400,
    ),
    lat: null,
    lon: null,
    sector: inferred.sector,
    subsector: inferred.subsector,
    industry: clean(company.mainBusinessLine?.type, 40),
    website: null,
    phone: null,
    email: null,
    employees: null,
    founded: yearOf(company.businessId?.registrationDate),
    description:
      descriptionOf(formLabel.description, line.description) ||
      'Société enregistrée au registre du commerce finlandais',
    enrichment: 'prh',
    evidence: {
      businessId: id,
      companyForm: form.type || null,
      tradeRegisterStatus: company.tradeRegisterStatus || null,
      mainBusinessLine: company.mainBusinessLine?.type || null,
    },
  };
}

/** Finnish companies by name, keyless. */
export async function searchPrh({ query, limit = 25, signal } = {}) {
  const name = clean(query, 120);
  if (!name) return { companies: [], note: 'Un nom est nécessaire.' };
  const params = new URLSearchParams({
    name,
    maxResults: String(Math.max(1, Math.min(Number(limit) || 25, 100))),
  });
  const response = await fetch(
    `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?${params}`,
    {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: signal ?? AbortSignal.timeout(25_000),
    },
  );
  if (!response.ok)
    throw Object.assign(new Error(`PRH HTTP ${response.status}`), {
      code: 'UPSTREAM',
      status: response.status,
    });
  const payload = await response.json();
  const companies = Array.isArray(payload?.companies) ? payload.companies : [];
  return {
    companies: companies
      .map(prhCompany)
      .filter(Boolean)
      .slice(0, Math.max(1, Math.min(Number(limit) || 25, 100))),
    note: payload?.totalResults === 0 ? 'Aucune société à ce nom.' : null,
  };
}

/** One ARES subject, in the shape the book stores. */
export function aresCompany(entity) {
  const name = clean(entity?.obchodniJmeno, 400);
  if (!name) return null;
  const address = entity.sidlo || {};
  const industry = (entity.czNace2008 || [])[0] || null;
  const inferred = inferSector(name, 'other');
  const ico = clean(entity.ico, 20);
  return {
    source: 'ares',
    sourceId: ico,
    registry: 'ARES',
    registryUrl: `https://wwwinfo.mfcr.cz/cgi-bin/ares/darv_bas.cgi?ico=${encodeURIComponent(ico || '')}`,
    name,
    legalName: name,
    country: clean(address.kodStatu, 3)?.toUpperCase() || 'CZ',
    region: clean(address.nazevKraje, 160),
    city: clean(address.nazevObce, 160),
    postalCode: clean(address.psc, 24),
    address: clean(address.textovaAdresa, 400),
    lat: null,
    lon: null,
    sector: inferred.sector,
    subsector: inferred.subsector,
    industry,
    website: null,
    phone: null,
    email: null,
    employees: null,
    founded: yearOf(entity.datumVzniku),
    description:
      descriptionOf(
        entity.pravniForma ? `Forme juridique ${entity.pravniForma}` : null,
        entity.dic ? `TVA ${entity.dic}` : null,
      ) || 'Sujet enregistré dans ARES',
    enrichment: 'ares',
    evidence: {
      ico,
      dic: entity.dic || null,
      legalForm: entity.pravniForma || null,
      primarySource: entity.primarniZdroj || null,
    },
  };
}

/** Czech subjects by name (POST) or by IČO (GET), keyless. */
export async function searchAres({ query, limit = 25, signal } = {}) {
  const text = clean(query, 120);
  if (!text) return { companies: [], note: 'Un nom ou un IČO est nécessaire.' };
  const options = {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: signal ?? AbortSignal.timeout(20_000),
  };
  let payload = null;
  if (/^\d{8}$/.test(text)) {
    const response = await fetch(
      `https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/${text}`,
      options,
    );
    if (!response.ok)
      throw Object.assign(new Error(`ARES HTTP ${response.status}`), {
        code: 'UPSTREAM',
        status: response.status,
      });
    payload = { ekonomickeSubjekty: [await response.json()] };
  } else {
    const response = await fetch(
      'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/vyhledat',
      {
        ...options,
        method: 'POST',
        headers: { ...options.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          obchodniJmeno: text,
          pocet: Math.max(1, Math.min(Number(limit) || 25, 100)),
        }),
      },
    );
    if (!response.ok)
      throw Object.assign(new Error(`ARES HTTP ${response.status}`), {
        code: 'UPSTREAM',
        status: response.status,
      });
    payload = await response.json();
  }
  const subjects = Array.isArray(payload?.ekonomickeSubjekty)
    ? payload.ekonomickeSubjekty
    : [];
  return {
    companies: subjects.map(aresCompany).filter(Boolean),
    note: subjects.length ? null : 'Aucun sujet à ce nom.',
  };
}

/** One BrasilAPI CNPJ record, in the shape the book stores. */
export function brasilCompany(record) {
  const name = clean(record?.razao_social, 400);
  if (!name) return null;
  const cnpj = clean(record.cnpj, 20);
  const inferred = inferSector(
    `${name} ${record.cnae_fiscal_descricao || ''}`,
    'other',
  );
  return {
    source: 'brasilapi',
    sourceId: cnpj,
    registry: 'CNPJ (BrasilAPI)',
    registryUrl: `https://cnpj.biz/${encodeURIComponent(cnpj || '')}`,
    name,
    legalName: name,
    country: 'BR',
    region: clean(record.uf, 4),
    city: clean(record.municipio, 160),
    postalCode: clean(record.cep, 24),
    address: clean(
      [record.logradouro, record.numero, record.bairro]
        .filter(Boolean)
        .join(' '),
      400,
    ),
    lat: null,
    lon: null,
    sector: inferred.sector,
    subsector: inferred.subsector,
    industry: clean(record.cnae_fiscal_descricao, 200),
    website: null,
    phone: clean(record.ddd_telefone_1, 60),
    email: clean(record.email, 160),
    employees: null,
    founded: yearOf(record.data_inicio_atividade),
    description: descriptionOf(
      record.descricao_situacao_cadastral,
      record.cnae_fiscal_descricao,
      record.porte ? `Porte ${record.porte}` : null,
    ),
    enrichment: 'brasilapi',
    evidence: {
      cnpj,
      situacao: record.descricao_situacao_cadastral || null,
      capitalSocial: record.capital_social ?? null,
      partners: Array.isArray(record.qsa)
        ? record.qsa.map((partner) => partner.nome_socio).filter(Boolean)
        : [],
    },
  };
}

/** One Brazilian company by CNPJ, keyless. */
export async function searchBrasilApi({ query, signal } = {}) {
  const digits = String(query || '').replace(/\D/g, '');
  if (digits.length !== 14)
    return {
      companies: [],
      note: 'Un CNPJ à 14 chiffres est nécessaire : l’API ne cherche pas par nom.',
    };
  const response = await fetch(
    `https://brasilapi.com.br/api/cnpj/v1/${digits}`,
    {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: signal ?? AbortSignal.timeout(20_000),
    },
  );
  if (response.status === 404)
    return { companies: [], note: 'CNPJ inconnu de la Receita.' };
  if (!response.ok)
    throw Object.assign(new Error(`BrasilAPI HTTP ${response.status}`), {
      code: 'UPSTREAM',
      status: response.status,
    });
  const company = brasilCompany(await response.json());
  return { companies: company ? [company] : [], note: null };
}

let secTickers = { at: 0, rows: [] };

async function loadSecTickers(signal) {
  if (Date.now() - secTickers.at < 3_600_000 && secTickers.rows.length)
    return secTickers.rows;
  // SEC's fair-access policy refuses anonymous clients: the User-Agent must
  // carry a way to reach the operator. The site contact is public. A 403 here is
  // usually the burst threshold, not a refusal: one short wait and one retry.
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'Sextant/1.0 (contact@sextant.app)',
  };
  let response = await fetch('https://www.sec.gov/files/company_tickers.json', {
    headers,
    signal: signal ?? AbortSignal.timeout(25_000),
  });
  if (response.status === 403) {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    response = await fetch('https://www.sec.gov/files/company_tickers.json', {
      headers,
      signal: signal ?? AbortSignal.timeout(25_000),
    });
  }
  if (!response.ok)
    throw Object.assign(new Error(`SEC HTTP ${response.status}`), {
      code: 'UPSTREAM',
      status: response.status,
    });
  const payload = await response.json();
  secTickers = {
    at: Date.now(),
    rows: Object.values(payload || {})
      .map((row) => ({
        cik: Number(row.cik_str),
        ticker: clean(row.ticker, 12),
        name: clean(row.title, 300),
      }))
      .filter((row) => row.name),
  };
  return secTickers.rows;
}

/** One SEC registrant, in the shape the book stores. */
export function secCompany(row) {
  const name = clean(row?.name, 400);
  if (!name) return null;
  const cik = String(row.cik).padStart(10, '0');
  const inferred = inferSector(name, 'other');
  return {
    source: 'sec',
    sourceId: cik,
    registry: 'SEC EDGAR',
    registryUrl: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-K`,
    name,
    legalName: name,
    country: 'US',
    region: null,
    city: null,
    postalCode: null,
    address: null,
    lat: null,
    lon: null,
    sector: inferred.sector,
    subsector: inferred.subsector,
    industry: null,
    website: null,
    phone: null,
    email: null,
    employees: null,
    founded: null,
    description: `Société cotée auprès de la SEC — ticker ${row.ticker || '?'}`,
    enrichment: 'sec',
    evidence: {
      cik,
      ticker: row.ticker || null,
      source: 'company_tickers.json',
    },
  };
}

/** US listed companies by name or ticker, keyless (fair-access headers). */
export async function searchSec({ query, limit = 25, signal } = {}) {
  const text = clean(query, 120)?.toLowerCase();
  if (!text)
    return { companies: [], note: 'Un nom ou un ticker est nécessaire.' };
  const rows = await loadSecTickers(signal);
  const matches = rows
    .filter(
      (row) =>
        row.name.toLowerCase().includes(text) ||
        String(row.ticker || '').toLowerCase() === text,
    )
    .slice(0, Math.max(1, Math.min(Number(limit) || 25, 100)));
  return {
    companies: matches.map(secCompany).filter(Boolean),
    note: matches.length ? null : 'Aucune société cotée à ce nom.',
  };
}

export function normalizeWebsite(value) {
  const text = clean(value, 600);
  if (!text) return null;
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return url.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

/** The one dispatcher Agent 1 and the chat use. */
export async function searchRegistry(source, params = {}) {
  const options = {
    ...params,
    signal: params.signal ?? AbortSignal.timeout(35_000),
  };
  switch (source) {
    case 'osm':
      return searchOsm(options);
    case 'gleif':
      return searchGleif(options);
    case 'annuaire':
      return searchAnnuaire(options);
    case 'brreg':
      return searchBrreg(options);
    case 'prh':
      return searchPrh(options);
    case 'ares':
      return searchAres(options);
    case 'brasilapi':
      return searchBrasilApi(options);
    case 'sec':
      return searchSec(options);
    case 'opencorporates':
      return searchOpenCorporates(options);
    case 'companieshouse':
      return searchCompaniesHouse(options);
    default:
      throw new Error(`Unknown registry: ${source}`);
  }
}

/** Sector label for a stored company, for the chat's prose. */
export function sectorLabel(sector) {
  return sectorOf(sector).label;
}

export { sleep };
