/**
 * Level 0 of the ladder, done by an agent — not by a table typed by hand.
 *
 * The explorer enumerates a country's jurisdictions from an updatable public
 * catalogue, looks each one up, reads the page it lands on, and records what it
 * saw: a downloadable file, an open-data API, a price, a records request, or
 * nothing conclusive. Every finding carries the URL it came from, the sentence
 * that justified it and the date it was read, so a later run can be compared
 * with this one instead of trusting it.
 *
 * What the explorer must never do: invent an access rule. A page it could not
 * read, a robots.txt that forbids it, a search that returns nothing — all of
 * that is written as `unknown` with its reason. « Pas de bulk » is only ever
 * written after the page was actually read.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { discoverFromCatalog } from './administrativeDivisions.js';

/** How a jurisdiction lets its register out. Same vocabulary as the dossier. */
export const ACCESS = Object.freeze({
  freeBulk: 'free-bulk',
  freeApi: 'free-api',
  request: 'request',
  paid: 'paid',
  none: 'none',
  unknown: 'unknown',
});

export const ACCESS_LABEL = Object.freeze({
  [ACCESS.freeBulk]: 'bulk gratuit',
  [ACCESS.freeApi]: 'API gratuite',
  [ACCESS.request]: 'sur demande',
  [ACCESS.paid]: 'payant',
  [ACCESS.none]: 'recherche seule',
  [ACCESS.unknown]: 'à explorer',
});

const USER_AGENT =
  'Sextant country explorer/1.0 (+registre public, une requête à la fois)';
// The HTML endpoint now answers 202 with a challenge; the lite one still lists
// results as plain links, which is all the agent needs.
const SEARCH_URL = 'https://lite.duckduckgo.com/lite/';
const DOSSIER_DIR = process.env.GEV_DOSSIER_DIR || '.gev/dossiers';

/** Signals read on the page. Order matters: a file beats a mention of a file. */
const SIGNALS = Object.freeze({
  file: /\.(zip|csv|txt|json|xlsx|xls|7z|gz)(\?|["'\s>]|$)/i,
  sftp: /\bsftp\b|\bftp\.[a-z0-9.-]+/i,
  api: /socrata|arcgis|data\.gov|\/api\/|opendata|open[-\s]?data|donn[ée]es ouvertes/i,
  request:
    /open[-\s]?records|foia|data[-\s]?request|records[-\s]?request|request[-\s]?form|demande de donn[ée]es/i,
  paid: /(\$|€|£)\s?\d|\bfees?\b|subscription|purchase|payable|prix|tarif|paid/i,
  bulk: /\bbulk\b|download|t[ée]l[ée]chargement|extract|full[-\s]?database|complete[-\s]?database/i,
  searchOnly: /\bsearch\b|recherche|business[-\s]?inquiry|entity[-\s]?search/i,
});

/** Strip tags and attributes so an evidence snippet reads like a sentence. */
export function pageText(html = '') {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Up to two short snippets around the strongest match, for the dossier. */
function evidenceFor(text, pattern) {
  const match = pattern.exec(text);
  if (!match) return [];
  const start = Math.max(0, match.index - 70);
  return [text.slice(start, Math.min(text.length, match.index + 110)).trim()];
}

/**
 * Read a registry page and say how it lets data out.
 *
 * Pure on purpose: the agent decides with this function, the tests feed it the
 * same HTML, so a wrong verdict is a bug in one place instead of a mystery in a
 * running collector.
 */
export function classifyRegistryPage(html, url = '') {
  const text = pageText(html);
  const target = String(url);
  // A download lives in an href, which pageText removes: scan the markup too.
  const fileLink =
    SIGNALS.file.test(target) ||
    SIGNALS.file.test(String(html)) ||
    SIGNALS.file.test(text);
  const api = SIGNALS.api.test(text);
  const sftp = SIGNALS.sftp.test(text);
  const request = SIGNALS.request.test(text);
  const paid = SIGNALS.paid.test(text);
  const bulk = SIGNALS.bulk.test(text);

  // A file link is matched in the markup, but the sentence that explains it is
  // in the text: fall back to the download wording so the dossier can quote it.
  const decide = (access, confidence, pattern) => ({
    access,
    label: ACCESS_LABEL[access],
    confidence,
    evidence: evidenceFor(text, pattern).length
      ? evidenceFor(text, pattern)
      : evidenceFor(text, SIGNALS.bulk),
    reader: 'page',
  });

  if (fileLink && paid) return decide(ACCESS.paid, 'medium', SIGNALS.file);
  if (fileLink) return decide(ACCESS.freeBulk, 'high', SIGNALS.file);
  if (sftp) return decide(ACCESS.freeBulk, 'high', SIGNALS.sftp);
  if (api && paid) return decide(ACCESS.paid, 'medium', SIGNALS.api);
  if (api && bulk) return decide(ACCESS.freeApi, 'medium', SIGNALS.api);
  if (request) return decide(ACCESS.request, 'medium', SIGNALS.request);
  if (paid && bulk) return decide(ACCESS.paid, 'medium', SIGNALS.paid);
  if (SIGNALS.searchOnly.test(text) && !bulk)
    return decide(ACCESS.none, 'low', SIGNALS.searchOnly);
  // A page that says nothing usable is not evidence of absence.
  return {
    access: ACCESS.unknown,
    label: ACCESS_LABEL[ACCESS.unknown],
    confidence: 'low',
    evidence: [],
    reader: 'page',
  };
}

/** Parse the DuckDuckGo HTML result page into `{title, url}` rows. */
export function parseSearchResults(html = '') {
  const rows = [];
  // The href and the class come in either order depending on the endpoint, so
  // the anchor is matched as a whole and the href read out of its tag.
  const anchor =
    /<a\b[^>]*class=["'][^"']*result(?:__a|-link)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match = anchor.exec(html);
  while (match && rows.length < 10) {
    const tag = match[0]
      .slice(0, match[0].indexOf('>') + 1)
      .replace(/&amp;/g, '&');
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1] || null;
    let url = href;
    const redirect = url && /[?&]uddg=([^&]+)/.exec(url);
    if (redirect) {
      try {
        url = decodeURIComponent(redirect[1]);
      } catch {
        url = null;
      }
    }
    if (url?.startsWith('//')) url = `https:${url}`;
    const title = pageText(match[1]);
    if (url && /^https?:\/\//i.test(url) && title)
      rows.push({ url, title: title.slice(0, 160) });
    match = anchor.exec(html);
  }
  return rows;
}

/** ccTLD that does not match the ISO code it belongs to. */
const TLD_ALIAS = Object.freeze({ GB: 'uk' });

/**
 * Does this address belong to the country being explored?
 *
 * A web search for a Czech town happily returns the Australian business
 * register, and the explorer used to record it as "free API" for that Czech
 * jurisdiction — a finding about another country presented as a finding about
 * this one. A two-letter last label is a ccTLD: it must be the country's own,
 * or the result is discarded. Generic endings (.com, .org, .info) and the
 * operator's own registries pass through.
 */
export function inJurisdiction(url, country) {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  const labels = host.split('.');
  const last = labels[labels.length - 1];
  if (last.length !== 2) return true;
  const code = String(country || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return true;
  return last === (TLD_ALIAS[code] || code.toLowerCase());
}

/** Prefer an official domain: a `.gov`, a `.gouv`, a registry-looking host. */
export function pickOfficialResult(results = []) {
  const score = (row) => {
    const host = (() => {
      try {
        return new URL(row.url).hostname;
      } catch {
        return '';
      }
    })();
    let value = 0;
    if (
      /\.gov(\.[a-z]{2})?$/i.test(host) ||
      /\.gouv\./i.test(host) ||
      /\.gob\./i.test(host)
    )
      value += 10;
    if (/sos\.|registry|registrar|corporat|business|companies/i.test(host))
      value += 4;
    if (/wikipedia|facebook|linkedin|youtube|reddit/i.test(host)) value -= 20;
    return value;
  };
  return (
    [...results].sort((left, right) => score(right) - score(left))[0] || null
  );
}

/**
 * A polite robots.txt check. Absent file means allowed; an explicit `Disallow`
 * for `*` on the path means the agent stops there.
 */
export async function robotsAllows(url, { fetchImpl = globalThis.fetch } = {}) {
  try {
    const origin = new URL(url).origin;
    const robots = await fetchImpl(`${origin}/robots.txt`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(8_000),
    });
    if (!robots.ok)
      return { allowed: true, reason: `robots.txt HTTP ${robots.status}` };
    const body = await robots.text();
    const path = new URL(url).pathname || '/';
    let applies = false;
    for (const line of body.split(/\r?\n/)) {
      const rule = /^\s*([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
      if (!rule) continue;
      const key = rule[1].toLowerCase();
      const value = rule[2].trim();
      if (key === 'user-agent')
        applies = value === '*' || /sextant/i.test(value);
      else if (applies && key === 'disallow' && value && value !== '/')
        if (path.startsWith(value))
          return { allowed: false, reason: `Disallow ${value}` };
    }
    return { allowed: true, reason: null };
  } catch (error) {
    return {
      allowed: true,
      reason: `robots.txt illisible (${error?.message || error})`,
    };
  }
}

async function fetchText(
  url,
  { fetchImpl = globalThis.fetch, timeoutMs = 12_000 } = {},
) {
  const response = await fetchImpl(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en;q=0.9,fr;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  return {
    status: response.status,
    ok: response.ok,
    html: response.ok ? await response.text() : '',
  };
}

async function searchWeb(query, { fetchImpl = globalThis.fetch } = {}) {
  const url = `${SEARCH_URL}?q=${encodeURIComponent(query)}`;
  const page = await fetchText(url, { fetchImpl, timeoutMs: 12_000 });
  if (!page.ok) return { results: [], error: `recherche HTTP ${page.status}` };
  return { results: parseSearchResults(page.html), error: null };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function dossierPath(country, root = null) {
  const code = String(country || '')
    .toUpperCase()
    .slice(0, 2);
  return resolve(root || DOSSIER_DIR, `${code}.json`);
}

export function readDossier(country, { root = null } = {}) {
  const path = dossierPath(country, root);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function writeDossier(country, payload, { root = null } = {}) {
  const path = dossierPath(country, root);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`);
  return path;
}

/**
 * One bounded exploration run.
 *
 * `limit` caps how many jurisdictions are looked at, so a browser click never
 * turns into fifty outbound requests. The run is resumable: jurisdictions
 * already read keep their finding and only the unexplored ones are visited.
 */
export async function exploreCountry(
  country,
  {
    limit = 6,
    fetchImpl = globalThis.fetch,
    delayMs = 1500,
    root = null,
    now = () => new Date(),
    catalogue = discoverFromCatalog,
    search = searchWeb,
  } = {},
) {
  const code = String(country || '')
    .trim()
    .toUpperCase()
    .slice(0, 2);
  if (!/^[A-Z]{2}$/.test(code))
    throw new TypeError('exploreCountry needs a two-letter country');
  const previous = readDossier(code, { root }) || { jurisdictions: [] };
  const known = new Map(
    (previous.jurisdictions || []).map((row) => [row.id, row]),
  );
  const areas = await catalogue(code, {
    level: 'state',
    limit: 250,
    fetchImpl,
  });
  const wanted = Math.max(1, Math.min(Number(limit) || 6, 25));
  const findings = [];
  const errors = [];
  let visited = 0;

  for (const area of areas) {
    if (visited >= wanted) break;
    const id = String(area.id || area.name);
    const before = known.get(id);
    if (before && before.access !== ACCESS.unknown) continue;
    visited += 1;
    const query = `${area.name} ${code} business registry bulk data download`;
    const result = { id, name: area.name, level: area.level || 'state' };
    try {
      const found = await search(query, { fetchImpl });
      if (found.error) throw new Error(found.error);
      const own = found.results.filter((row) => inJurisdiction(row.url, code));
      if (!own.length && found.results.length) {
        const foreign = (() => {
          try {
            return new URL(found.results[0].url).hostname;
          } catch {
            return '? ';
          }
        })();
        throw Object.assign(
          new Error(
            `résultat hors juridiction (${foreign}) — aucune source ${code} trouvée`,
          ),
          { code: 'FOREIGN' },
        );
      }
      const target = pickOfficialResult(own);
      if (!target)
        throw Object.assign(new Error('aucun résultat officiel'), {
          code: 'NO_RESULT',
        });
      const allowed = await robotsAllows(target.url, { fetchImpl });
      if (!allowed.allowed)
        throw Object.assign(
          new Error(`robots.txt refuse (${allowed.reason})`),
          {
            code: 'ROBOTS',
          },
        );
      const page = await fetchText(target.url, { fetchImpl });
      const verdict = classifyRegistryPage(page.html, target.url);
      findings.push({
        ...result,
        url: target.url,
        httpStatus: page.status,
        access: verdict.access,
        accessLabel: verdict.label,
        confidence: verdict.confidence,
        format: SIGNALS.file.test(target.url) ? 'fichier' : null,
        evidence: verdict.evidence,
        query,
        readAt: now().toISOString(),
      });
    } catch (error) {
      findings.push({
        ...result,
        url: null,
        access: ACCESS.unknown,
        accessLabel: ACCESS_LABEL[ACCESS.unknown],
        confidence: 'low',
        evidence: [],
        reason: String(error?.message || error).slice(0, 240),
        query,
        readAt: now().toISOString(),
      });
      errors.push({
        id,
        reason: String(error?.message || error).slice(0, 240),
      });
    }
    await sleep(delayMs);
  }

  for (const row of findings) known.set(row.id, row);
  const jurisdictions = [...known.values()].sort((left, right) =>
    String(left.name).localeCompare(String(right.name)),
  );
  const counts = jurisdictions.reduce((totals, row) => {
    totals[row.access] = (totals[row.access] || 0) + 1;
    return totals;
  }, {});
  const dossier = {
    country: code,
    version: 2,
    runs: (previous.runs || 0) + 1,
    lastRunAt: now().toISOString(),
    lastVisited: visited,
    lastErrors: errors.slice(0, 10),
    catalogue: { areas: areas.length, source: 'countries-states-cities' },
    jurisdictions,
    counts,
    total: jurisdictions.length,
  };
  writeDossier(code, dossier, { root });
  return dossier;
}
