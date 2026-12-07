import { fetchPublicText } from './fetchPublic.js';
import { normalizeWebsite } from './registries.js';
import { sectorOf } from './sectors.js';

/**
 * Agent 2's brain: everything it can learn about one company from sources that
 * are public and permitted.
 *
 * The rules it follows, and the API reports them as they are:
 *  - the company's own website is fetched, read and never stored beyond the
 *    extracted facts (no page copies, no images);
 *  - social profiles are recorded as links when the company publishes them;
 *    Instagram, Facebook and LinkedIn themselves are not crawled — they require
 *    a signed-in session and forbid automated collection;
 *  - a search provider is used only when the operator configured one, and what
 *    it contributes is a snippet with its URL as evidence;
 *  - every figure carries its basis: `reported` (the source states it) or
 *    `estimated` (derived from staff count and sector ratio).
 */

const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi;
const PHONE_PATTERN = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const BAD_EMAIL_HOSTS = /\.(png|jpe?g|gif|webp|svg|css|js|woff2?)$/i;
const FREE_MAIL =
  /@(gmail|yahoo|hotmail|outlook|orange|free|wanadoo|laposte|sfr)\./i;

function decodeEntities(text) {
  return String(text)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function stripTags(html) {
  return decodeEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function meta(html, names) {
  for (const name of names) {
    const pattern = new RegExp(
      `<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']+)["']`,
      'i',
    );
    const match = pattern.exec(html);
    if (match?.[1]) return decodeEntities(match[1]).trim();
    const reversed = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property)=["']${name}["']`,
      'i',
    );
    const other = reversed.exec(html);
    if (other?.[1]) return decodeEntities(other[1]).trim();
  }
  return null;
}

/** Every JSON-LD block, parsed; malformed blocks are dropped individually. */
function jsonLdBlocks(html) {
  const blocks = [];
  const pattern =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = pattern.exec(html))) {
    try {
      const parsed = JSON.parse(match[1].trim());
      if (Array.isArray(parsed)) blocks.push(...parsed);
      else if (parsed && typeof parsed === 'object') blocks.push(parsed);
    } catch {
      // A single broken block does not invalidate the page's other blocks.
    }
  }
  return blocks;
}

function flattenJsonLd(blocks) {
  const items = [];
  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 4) return;
    items.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value))
        value.forEach((entry) => walk(entry, depth + 1));
      else if (value && typeof value === 'object') walk(value, depth + 1);
    }
  };
  blocks.forEach((block) => walk(block));
  return items;
}

function typeOf(node) {
  const type = node?.['@type'];
  return Array.isArray(type) ? type.join(',') : String(type || '');
}

function socialFromLink(href) {
  const url = String(href || '');
  const find = (host) => {
    try {
      const parsed = new URL(url, 'https://x.invalid');
      if (!parsed.hostname.endsWith(host)) return null;
      if (parsed.pathname === '/' || !parsed.pathname) return null;
      if (
        host === 'facebook.com' &&
        /^\/(sharer|dialog|plugins|tr)/.test(parsed.pathname)
      )
        return null;
      return `https://www.${host}${parsed.pathname.replace(/\/$/, '')}`;
    } catch {
      return null;
    }
  };
  return {
    linkedin: find('linkedin.com'),
    facebook: find('facebook.com'),
    instagram: find('instagram.com'),
    tiktok: find('tiktok.com'),
    twitter: find('twitter.com') || find('x.com'),
  };
}

/**
 * Facts from one HTML page. Pure: no network, no store, so the tests can pin
 * exactly what the agent claims from a page.
 * @param {string} html
 * @param {string} [baseUrl]
 */
export function extractPublicFacts(html, baseUrl = '') {
  const source = String(html || '');
  const text = stripTags(source);
  const title =
    meta(source, ['og:title', 'twitter:title']) ||
    decodeEntities(
      /<title[^>]*>([\s\S]*?)<\/title>/i.exec(source)?.[1] || '',
    ).trim() ||
    null;
  const description =
    meta(source, ['og:description', 'description', 'twitter:description']) ||
    null;
  const siteName = meta(source, ['og:site_name']) || null;

  const emails = new Set();
  const mailtoPattern = /mailto:([^"'?>\s]+)/gi;
  let mailto;
  while ((mailto = mailtoPattern.exec(source))) {
    const value = decodeURIComponent(mailto[1]).trim().toLowerCase();
    if (EMAIL_PATTERN.test(value)) emails.add(value);
    EMAIL_PATTERN.lastIndex = 0;
  }
  for (const candidate of text.match(EMAIL_PATTERN) || []) {
    const value = candidate.toLowerCase();
    if (!BAD_EMAIL_HOSTS.test(value)) emails.add(value);
  }

  const phones = new Set();
  const telPattern = /tel:([+0-9().\s-]{6,})/gi;
  let tel;
  while ((tel = telPattern.exec(source))) {
    const value = tel[1].replace(/[^\d+]/g, '');
    if (value.replace(/\D/g, '').length >= 7) phones.add(value);
  }
  for (const candidate of text.match(PHONE_PATTERN) || []) {
    const value = candidate.replace(/[^\d+]/g, '');
    if (
      value.replace(/\D/g, '').length >= 9 &&
      value.replace(/\D/g, '').length <= 15
    )
      phones.add(value);
  }

  const socials = {
    linkedin: null,
    facebook: null,
    instagram: null,
    tiktok: null,
    twitter: null,
  };
  const hrefPattern = /href=["']([^"']+)["']/gi;
  let href;
  while ((href = hrefPattern.exec(source))) {
    const found = socialFromLink(href[1]);
    for (const [key, value] of Object.entries(found)) {
      if (value && !socials[key]) socials[key] = value;
    }
  }

  const blocks = jsonLdBlocks(source);
  const nodes = flattenJsonLd(blocks);
  const organization = nodes.find((node) =>
    /Organization|LocalBusiness|Store|Restaurant|Corporation|Company/i.test(
      typeOf(node),
    ),
  );
  const products = [];
  const prices = [];
  let image = meta(source, ['og:image']) || null;
  for (const node of nodes) {
    if (/Product|Offer|MenuItem|Service/i.test(typeOf(node))) {
      if (typeof node.name === 'string') products.push(node.name.trim());
      const price =
        node.price ??
        node.offers?.price ??
        node.offers?.[0]?.price ??
        node.priceSpecification?.price;
      const currency =
        node.priceCurrency ??
        node.offers?.priceCurrency ??
        node.offers?.[0]?.priceCurrency ??
        node.priceSpecification?.priceCurrency;
      if (price !== undefined && price !== null)
        prices.push({
          value: String(price).slice(0, 20),
          currency: currency || null,
        });
    }
    if (!image && typeof node.image === 'string') image = node.image;
  }
  const telephone = organization?.telephone;
  if (typeof telephone === 'string' && telephone.replace(/\D/g, '').length >= 7)
    phones.add(telephone.replace(/[^\d+]/g, ''));
  const email = organization?.email;
  if (typeof email === 'string' && EMAIL_PATTERN.test(email))
    emails.add(email.toLowerCase());
  EMAIL_PATTERN.lastIndex = 0;

  const addressNode = organization?.address;
  const address =
    typeof addressNode === 'string'
      ? addressNode
      : addressNode && typeof addressNode === 'object'
        ? [
            addressNode.streetAddress,
            addressNode.postalCode,
            addressNode.addressLocality,
            addressNode.addressCountry,
          ]
            .filter(Boolean)
            .join(' ')
        : null;

  const navWords =
    /produits?|products?|catalogue|collections?|boutique|services?|prestations?|menu/i;
  const navLinks = [];
  const anchorPattern =
    /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi;
  let anchor;
  while ((anchor = anchorPattern.exec(source))) {
    const label = stripTags(anchor[2]).slice(0, 80);
    if (label && navWords.test(label)) navLinks.push(label);
  }

  return {
    url: baseUrl || null,
    title,
    siteName,
    description,
    emails: [...emails].slice(0, 5),
    phones: [...phones].slice(0, 5),
    socials,
    address: address ? String(address).slice(0, 400) : null,
    products: [...new Set(products.map((name) => name.slice(0, 120)))].slice(
      0,
      40,
    ),
    prices: prices.slice(0, 12),
    navLabels: [...new Set(navLinks)].slice(0, 12),
    image: image ? String(image).slice(0, 600) : null,
    text: text.slice(0, 6000),
  };
}

/** Money mentions in public text: reported figures only, with their source. */
export function extractRevenue(text) {
  const source = String(text || '');
  const patterns = [
    /chiffre d['’]affaires[^.\d]{0,40}([\d\s.,]+)\s*(milliards?|millions?|mds?|m)?\s*(?:d['’]\s*)?(?:euros?|€|eur)/i,
    /\bCA\b[^.\d]{0,20}([\d\s.,]+)\s*(milliards?|millions?|mds?|m)?\s*(?:euros?|€|eur)/i,
    /revenue[^.\d]{0,30}([\d\s.,]+)\s*(billion|million|bn|m)?\s*(?:euros?|eur|usd|\$|dollars?)/i,
    /turnover[^.\d]{0,30}([£$€]?)\s*([\d\s.,]+)\s*(billion|million|bn|m)?/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(source);
    if (!match) continue;
    const raw = match[1] && /[£$€]/.test(match[1]) ? match[2] : match[1];
    const unit = String(match[2] || match[3] || '').toLowerCase();
    const numeric = Number(String(raw).replace(/\s/g, '').replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric <= 0) continue;
    const scale = /milliard|billion|bn|mds/.test(unit)
      ? 1_000_000_000
      : /million|\bm\b/.test(unit)
        ? 1_000_000
        : 1;
    return {
      value: Math.round(numeric * scale),
      currency: /£/.test(source) ? 'GBP' : 'EUR',
    };
  }
  return null;
}

/** Staff counts stated in public text. */
export function extractEmployees(text) {
  const source = String(text || '');
  const patterns = [
    /(\d{1,6})\s*(?:salari[eé]s?|employ[eé]s?|collaborateurs?|personnes)/i,
    /(?:effectif|staff|team|équipe)[^.\d]{0,20}(\d{1,6})/i,
    /(\d{1,6})\s*(?:employees|staff|people)/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(source);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > 0 && value < 2_000_000) return value;
  }
  return null;
}

export function estimateRevenue(sector, employees) {
  if (!Number.isFinite(employees) || employees <= 0) return null;
  const arpe = sectorOf(sector).arpe;
  return Math.round(employees * arpe);
}

/**
 * Optional search provider. Three shapes are supported because operators
 * already have one of them: Serper (Google results), Brave Search, or a
 * self-hosted SearXNG. Without any, enrichment stays keyless and says so.
 */
export async function searchPublicWeb(query, { limit = 6 } = {}) {
  const text = String(query || '').trim();
  if (!text) return { results: [], provider: null, note: 'empty query' };
  if (process.env.SERPER_API_KEY) {
    const response = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'X-API-KEY': process.env.SERPER_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: text, num: limit, gl: 'fr', hl: 'fr' }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Serper HTTP ${response.status}`);
    const payload = await response.json();
    return {
      provider: 'serper',
      results: (payload.organic || []).slice(0, limit).map((item) => ({
        title: item.title,
        url: item.link,
        snippet: item.snippet,
      })),
      note: null,
    };
  }
  if (process.env.BRAVE_SEARCH_API_KEY) {
    const params = new URLSearchParams({ q: text, count: String(limit) });
    const response = await fetch(
      `https://api.search.brave.com/res/v1/web/search?${params}`,
      {
        headers: {
          Accept: 'application/json',
          'X-Subscription-Token': process.env.BRAVE_SEARCH_API_KEY,
        },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) throw new Error(`Brave HTTP ${response.status}`);
    const payload = await response.json();
    return {
      provider: 'brave',
      results: (payload.web?.results || []).slice(0, limit).map((item) => ({
        title: item.title,
        url: item.url,
        snippet: item.description,
      })),
      note: null,
    };
  }
  if (process.env.SEARXNG_URL) {
    const base = process.env.SEARXNG_URL.replace(/\/$/, '');
    const params = new URLSearchParams({
      q: text,
      format: 'json',
      language: 'fr',
    });
    const response = await fetch(`${base}/search?${params}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`SearXNG HTTP ${response.status}`);
    const payload = await response.json();
    return {
      provider: 'searxng',
      results: (payload.results || []).slice(0, limit).map((item) => ({
        title: item.title,
        url: item.url,
        snippet: item.content,
      })),
      note: null,
    };
  }
  return {
    results: [],
    provider: null,
    note: 'Aucun fournisseur de recherche configuré (SERPER_API_KEY, BRAVE_SEARCH_API_KEY ou SEARXNG_URL).',
  };
}

/** 0–100: how much of the commercial picture this record actually holds. */
export function completenessOf(company) {
  const checks = [
    [company.name, 8],
    [company.country, 4],
    [company.city, 4],
    [company.address, 6],
    [company.lat != null && company.lon != null, 8],
    [company.website, 10],
    [company.phone, 8],
    [company.email, 8],
    [company.linkedin || company.facebook || company.instagram, 6],
    [company.products || company.services, 10],
    [company.employees != null, 8],
    [company.revenue != null, 10],
    [company.description, 5],
    [company.director, 5],
  ];
  const total = checks.reduce((sum, [, weight]) => sum + weight, 0);
  const earned = checks.reduce(
    (sum, [ok, weight]) => sum + (ok ? weight : 0),
    0,
  );
  return Math.round((earned / total) * 100);
}

/**
 * Enrich one stored company in place. Returns the patch it applied plus the
 * evidence trail, so the API can show where each field came from.
 * @param {object} company A row from the store.
 * @param {{search?: boolean, signal?: AbortSignal}} [options]
 */
export async function enrichCompany(company, { search = true, signal } = {}) {
  const evidence = {};
  const patch = {};
  const notes = [];
  const website = normalizeWebsite(company.website);
  let page = null;
  let homePage = null;
  if (website) {
    try {
      const response = await fetchPublicText(website, {
        signal,
        timeoutMs: 9000,
      });
      page = extractPublicFacts(response.text, response.url);
      homePage = { url: response.url, text: response.text };
      evidence.facts = { url: response.url, fetchedAt: Date.now() };
    } catch (error) {
      notes.push(`site: ${error.code || error.message}`);
    }
  }
  const searchResults = [];
  if (
    search &&
    (process.env.SERPER_API_KEY ||
      process.env.BRAVE_SEARCH_API_KEY ||
      process.env.SEARXNG_URL)
  ) {
    const place = [company.city, company.country].filter(Boolean).join(' ');
    const queries = [`"${company.name}" ${place}`.trim()];
    if (!company.phone && !company.email)
      queries.push(`"${company.name}" ${place} contact email téléphone`);
    queries.push(`"${company.name}" ${place} linkedin`);
    for (const query of queries.slice(0, 3)) {
      try {
        const result = await searchPublicWeb(query);
        searchResults.push(...result.results);
      } catch (error) {
        notes.push(`recherche: ${error.message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    if (searchResults.length) evidence.search = searchResults.slice(0, 6);
  }
  const snippetText = searchResults
    .map((item) => `${item.title} ${item.snippet}`)
    .join(' ');
  const combinedText = `${page?.text || ''} ${page?.description || ''} ${snippetText}`;

  if (!company.phone && page?.phones?.length) {
    patch.phone = page.phones[0];
    evidence.phone = { url: page.url, method: 'page' };
  }
  if (!company.phone) {
    const fromSearch = /(\+?\d[\d\s().-]{8,}\d)/.exec(snippetText);
    if (fromSearch) {
      patch.phone = fromSearch[1].replace(/[^\d+]/g, '');
      evidence.phone = {
        method: 'search-snippet',
        url: searchResults[0]?.url || null,
      };
    }
  }
  if (!company.email) {
    const candidate =
      page?.emails?.find((value) => !FREE_MAIL.test(value)) ||
      page?.emails?.[0];
    if (candidate) {
      patch.email = candidate;
      evidence.email = { url: page?.url || null, method: 'page' };
    } else {
      const fromSearch = EMAIL_PATTERN.exec(snippetText);
      EMAIL_PATTERN.lastIndex = 0;
      if (fromSearch) {
        patch.email = fromSearch[0].toLowerCase();
        evidence.email = {
          method: 'search-snippet',
          url: searchResults[0]?.url || null,
        };
      }
    }
  }
  if (page?.socials) {
    for (const [key, value] of Object.entries(page.socials)) {
      if (value && !company[key]) {
        patch[key] = value;
        evidence[key] = { url: value, method: 'page' };
      }
    }
  }
  if (!company.linkedin && searchResults.length) {
    const linkedin = searchResults.find((item) =>
      /linkedin\.com\/company\//i.test(item.url || ''),
    );
    if (linkedin) {
      patch.linkedin = linkedin.url.split('?')[0];
      evidence.linkedin = { url: linkedin.url, method: 'search' };
    }
  }
  if (!company.website) {
    const own = searchResults.find((item) => {
      try {
        const host = new URL(item.url).hostname.replace(/^www\./, '');
        const slug = company.name
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]/g, '');
        return (
          slug.length > 3 &&
          host.replace(/[^a-z0-9]/g, '').includes(slug.slice(0, 8))
        );
      } catch {
        return false;
      }
    });
    if (own) {
      patch.website = own.url;
      evidence.website = { url: own.url, method: 'search' };
    }
  }
  if (!company.description && (page?.description || page?.siteName)) {
    patch.description = page.description || page.siteName;
    evidence.description = { url: page?.url || null, method: 'page' };
  }
  const products = [
    ...(page?.products || []),
    ...(page?.navLabels || []),
  ].filter((value, index, list) => value && list.indexOf(value) === index);
  if (products.length && !company.products) {
    patch.products = products.slice(0, 12).join(' · ');
    evidence.products = {
      url: page?.url || null,
      method: 'page-structured-data',
    };
  }
  if (page?.prices?.length && !company.services) {
    patch.services = page.prices
      .slice(0, 6)
      .map(
        (price) =>
          `${price.value}${price.currency ? ` ${price.currency}` : ''}`,
      )
      .join(' · ');
    evidence.prices = {
      url: page?.url || null,
      method: 'page-structured-data',
    };
  }
  if (!company.address && page?.address) {
    patch.address = page.address;
    evidence.address = {
      url: page?.url || null,
      method: 'page-structured-data',
    };
  }
  if (company.employees == null) {
    const stated = extractEmployees(combinedText);
    if (stated) {
      patch.employees = stated;
      evidence.employees = { method: 'public-text' };
    }
  }
  const revenue = extractRevenue(combinedText);
  if (
    revenue &&
    (company.revenue == null || company.revenueBasis !== 'reported')
  ) {
    patch.revenue = revenue.value;
    patch.revenueCurrency = revenue.currency;
    patch.revenueBasis = 'reported';
    evidence.revenue = {
      method: 'public-text',
      url: searchResults[0]?.url || page?.url || null,
    };
  } else if (
    company.revenue == null &&
    Number.isFinite(patch.employees ?? company.employees)
  ) {
    const estimate = estimateRevenue(
      company.sector,
      patch.employees ?? company.employees,
    );
    if (estimate) {
      patch.revenue = estimate;
      patch.revenueCurrency = 'EUR';
      patch.revenueBasis = 'estimated';
      evidence.revenue = { method: 'estimated', basis: 'secteur × effectif' };
    }
  }
  // The dossier (registry identity, legal notice, platform links) is not built
  // here any more. Deep research is a reading action someone asks for from a
  // fiche, not a step the background queue repeats on 140 000 rows: it is
  // served by POST /api/businesses/research, on demand.
  const merged = { ...company, ...patch };
  patch.completeness = completenessOf(merged);
  patch.confidence =
    evidence.facts || evidence.revenue?.method === 'public-text'
      ? patch.completeness > 65
        ? 'high'
        : 'medium'
      : patch.completeness > 40
        ? 'medium'
        : 'low';
  patch.enrichState = 'enriched';
  patch.enrichedAt = Date.now();
  patch.evidence = {
    ...(company.evidence || {}),
    ...evidence,
    notes: notes.length ? notes : undefined,
    searchProvider: searchResults.length
      ? process.env.SERPER_API_KEY
        ? 'serper'
        : process.env.BRAVE_SEARCH_API_KEY
          ? 'brave'
          : 'searxng'
      : undefined,
  };
  return { patch, notes, evidence, facts: page, searchResults };
}
