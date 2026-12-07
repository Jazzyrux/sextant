#!/usr/bin/env node
/**
 * Sonder les 27 portails de l'UE avant d'en déclarer une pièce.
 *
 * Une pièce n'entre dans `countryPieces.js` que si elle a répondu autre chose
 * qu'une page HTML : ce script essaie, pays par pays, l'API CKAN
 * (`package_search`), l'API uData (le moteur de data.gouv.fr), le point d'entrée
 * propre au portail, puis le hub européen en dernier recours. Il imprime ce que
 * chaque portail a réellement répondu — y compris « non ».
 *
 *   node scripts/probe-eu-pieces.mjs [--json]
 */

const USER_AGENT = 'Sextant country pieces probe';
const TIMEOUT_MS = 20_000;

const COUNTRIES = [
  ['DE', ['https://www.govdata.de/ckan/api/3/action/package_search?q=unternehmen&rows=2']],
  ['AT', ['https://data.gv.at/api/3/action/package_search?q=unternehmen&rows=2']],
  ['BE', [
    'https://data.gov.be/api/3/action/package_search?q=companies&rows=2',
    'https://data.gov.be/en/api/3/action/package_search?q=companies&rows=2',
  ]],
  ['BG', ['https://data.egov.bg/api/3/action/package_search?q=companies&rows=2']],
  ['CY', ['https://data.gov.cy/api/3/action/package_search?q=companies&rows=2']],
  ['HR', ['https://data.gov.hr/api/3/action/package_search?q=companies&rows=2']],
  ['DK', [
    'https://datavejviser.dk/api/3/action/package_search?q=companies&rows=2',
    'https://www.opendata.dk/api/3/action/package_search?q=companies&rows=2',
  ]],
  ['ES', [
    'https://datos.gob.es/apidata/catalog/dataset?_pageSize=2',
    'https://datos.gob.es/apidata/catalog/dataset/title/empresas?_pageSize=2',
  ]],
  ['EE', [
    'https://avaandmed.eesti.ee/api/3/action/package_search?q=ettevotted&rows=2',
    'https://avaandmed.eesti.ee/api/datasets?q=ettevotted&limit=2',
  ]],
  ['FI', ['https://avoindata.fi/api/3/action/package_search?q=companies&rows=2']],
  ['FR', ['https://www.data.gouv.fr/api/1/datasets/?q=entreprises&page_size=2']],
  ['GR', [
    'https://data.gov.gr/api/v1/query/datasets?q=companies',
    'https://data.gov.gr/api/3/action/package_search?q=companies&rows=2',
  ]],
  ['HU', ['https://kozadatportal.hu/api/3/action/package_search?q=cegek&rows=2']],
  ['IE', ['https://data.gov.ie/api/3/action/package_search?q=companies&rows=2']],
  ['IT', ['https://www.dati.gov.it/opendata/api/3/action/package_search?q=imprese&rows=2']],
  ['LV', ['https://data.gov.lv/api/3/action/package_search?q=uznemumi&rows=2']],
  ['LT', [
    'https://data.gov.lt/api/3/action/package_search?q=imones&rows=2',
    'https://data.gov.lt/api/v1/datasets/?q=imones&page_size=2',
  ]],
  ['LU', ['https://data.public.lu/api/1/datasets/?q=entreprises&page_size=2']],
  ['MT', ['https://open.data.gov.mt/api/3/action/package_search?q=companies&rows=2']],
  ['NL', [
    'https://data.overheid.nl/api/3/action/package_search?q=bedrijven&rows=2',
    'https://api.data.overheid.nl/api/3/action/package_search?q=bedrijven&rows=2',
  ]],
  ['PL', ['https://api.dane.gov.pl/1.4/datasets?q=firmy&per_page=2']],
  ['PT', ['https://dados.gov.pt/api/1/datasets/?q=empresas&page_size=2']],
  ['RO', ['https://data.gov.ro/api/3/action/package_search?q=companii&rows=2']],
  ['SK', ['https://data.gov.sk/api/3/action/package_search?q=firmy&rows=2']],
  ['SI', ['https://podatki.gov.si/api/3/action/package_search?q=podjetja&rows=2']],
  ['SE', ['https://api.dataportal.se/search?q=f%C3%B6retag&limit=2']],
  ['CZ', [
    'https://data.gov.cz/api/3/action/package_search?q=firmy&rows=2',
    'https://data.gov.cz/datov%C3%A9-sady?q=firmy',
  ]],
];

const EU_HUB = 'https://data.europa.eu/api/hub/search/search?q=companies&limit=2';

/** What an answer looks like, or null when it is not machine-readable. */
export function shapeOf(payload) {
  if (Array.isArray(payload?.result?.results)) return 'ckan';
  if (Array.isArray(payload?.data)) return 'udata';
  if (Array.isArray(payload?.result?.items)) return 'json';
  if (Array.isArray(payload?.items)) return 'json';
  if (Array.isArray(payload?.results)) return 'json';
  if (Array.isArray(payload)) return 'json';
  if (Array.isArray(payload?.result?.results?.results)) return 'eu-hub';
  return null;
}

function firstTitle(payload) {
  const list =
    payload?.result?.results || payload?.data || payload?.results || payload?.items || [];
  const first = Array.isArray(list) ? list[0] : null;
  return first?.title || first?.name || first?.id || null;
}

async function probe(url) {
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    if (!response.ok) return { url, status: response.status, shape: null };
    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      return { url, status: response.status, shape: null, note: 'html' };
    }
    return { url, status: response.status, shape: shapeOf(payload), title: firstTitle(payload) };
  } catch (error) {
    return { url, status: null, shape: null, note: String(error?.message || error).slice(0, 60) };
  }
}

const results = await Promise.all(
  COUNTRIES.map(async ([country, urls]) => {
    for (const url of urls) {
      const answer = await probe(url);
      if (answer.shape) return { country, ...answer };
    }
    return { country, url: urls[0], status: null, shape: null, note: 'aucune réponse lisible' };
  }),
);

const hub = await probe(EU_HUB);
const rows = results.map((row) => ({
  country: row.country,
  shape: row.shape,
  status: row.status,
  endpoint: row.shape ? row.url : null,
  title: row.title ? String(row.title).slice(0, 60) : null,
  note: row.note || null,
}));

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ rows, hub }, null, 2));
} else {
  for (const row of rows) {
    console.log(
      [
        row.country,
        row.shape || '—',
        String(row.status || '').padEnd(3),
        (row.endpoint || '').slice(0, 78),
        row.title ? `· ${row.title}` : row.note ? `· ${row.note}` : '',
      ].join(' '),
    );
  }
  console.log(
    'hub européen',
    hub.shape || '—',
    hub.status,
    hub.title ? `· ${String(hub.title).slice(0, 60)}` : hub.note || '',
  );
}
