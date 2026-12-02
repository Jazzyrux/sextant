import { fetchPublicText } from './fetchPublic.js';
import { runConnector } from './connectorSmith.js';
import { dossierLevelReport } from './dossierLevels.js';

/**
 * One company's public dossier: who it is, what it does, who runs it and where
 * to find it.
 *
 * The enrichment agent already reads a company's own website. That is not
 * enough to answer a commercial reader, so this module adds the pieces that
 * live elsewhere and are still public:
 *
 *  - the official registry record (France: the open `recherche-entreprises`
 *    API, which carries the legal form code, the NAF activity, the staff band,
 *    the creation date and the officers) — the identity block below is copied
 *    from it verbatim, never inferred;
 *  - the company's own legal notice (« mentions légales »), which is the only
 *    public place that states a share capital, an RCS number, a VAT number and
 *    the publication director;
 *  - a profile link per platform, but only when one was actually seen: the
 *    published page link or a search hit. Otherwise the dossier carries a
 *    *search* link and says so, because a guessed profile URL is a lie.
 *
 * Every value keeps the URL it came from, and every field that could not be
 * established is listed in `missing` with the reason — a dossier that hides its
 * holes is worse than no dossier.
 */

/** INSEE « catégorie juridique » labels, verbatim (nomenclature 2010+). */
const LEGAL_FORMS = Object.freeze({
  1000: 'Entrepreneur individuel',
  1100: 'Artisan-commerçant',
  1200: 'Commerçant',
  1300: 'Artisan',
  1400: 'Officier public ou ministériel',
  1500: 'Profession libérale',
  1600: 'Exploitant agricole',
  1700: 'Agent commercial',
  1900: 'Autre personne physique',
  2110: 'Indivision entre personnes physiques',
  5202: 'Société en nom collectif (SNC)',
  5308: 'Société en commandite par actions (SCA)',
  5385: "Société d'exercice libéral en commandite par actions",
  5410: 'SARL nationale',
  5415: "SARL d'économie mixte",
  5458: 'SARL coopérative ouvrière de production (SCOP)',
  5485: "Société d'exercice libéral à responsabilité limitée (SELARL)",
  5498: 'SARL unipersonnelle (EURL)',
  5499: 'Société à responsabilité limitée (SARL)',
  5510: 'SA nationale à conseil d’administration',
  5599: 'SA à conseil d’administration',
  5699: 'SA à directoire',
  5710: 'Société par actions simplifiée (SAS)',
  5720: 'SAS unipersonnelle (SASU)',
  5785: "Société d'exercice libéral par action simplifiée (SELAS)",
  5800: 'Société européenne (SE)',
  6220: "Groupement d'intérêt économique (GIE)",
  6317: 'Société coopérative agricole',
  6533: "Groupement agricole d'exploitation en commun (GAEC)",
  6540: 'Société civile immobilière (SCI)',
  6585: 'Société civile professionnelle (SCP)',
  6598: 'Exploitation agricole à responsabilité limitée (EARL)',
  6599: 'Autre société civile',
  6901: 'Autre personne de droit privé inscrite au RCS',
  7210: 'Commune',
  9220: 'Association déclarée',
  9230: "Association déclarée reconnue d'utilité publique",
  9300: 'Fondation',
  9900: 'Autre personne morale de droit privé',
});

/** NAF rev. 2 sections: the "industry" a reader actually asks about. */
const NAF_SECTIONS = Object.freeze({
  A: 'Agriculture, sylviculture et pêche',
  B: 'Industries extractives',
  C: 'Fabrication',
  D: "Production et distribution d'électricité et de gaz",
  E: "Distribution d'eau, assainissement, gestion des déchets",
  F: 'Construction',
  G: 'Commerce de gros et de détail',
  H: 'Transports et entreposage',
  I: 'Hébergement et restauration',
  J: 'Information et communication',
  K: "Activités financières et d'assurance",
  L: 'Activités immobilières',
  M: 'Activités spécialisées, scientifiques et techniques',
  N: 'Services administratifs et de soutien',
  O: 'Administration publique',
  P: 'Enseignement',
  Q: 'Santé humaine et action sociale',
  R: 'Arts, spectacles et activités récréatives',
  S: 'Autres activités de services',
  T: 'Activités des ménages',
  U: 'Activités extraterritoriales',
});

/** INSEE staff bands: lower bound plus the published range, both kept. */
const STAFF_BANDS = Object.freeze({
  '00': { headcount: 0, label: '0 salarié' },
  '01': { headcount: 1, label: '1 à 2 salariés' },
  '02': { headcount: 3, label: '3 à 5 salariés' },
  '03': { headcount: 6, label: '6 à 9 salariés' },
  11: { headcount: 10, label: '10 à 19 salariés' },
  12: { headcount: 20, label: '20 à 49 salariés' },
  21: { headcount: 50, label: '50 à 99 salariés' },
  22: { headcount: 100, label: '100 à 199 salariés' },
  31: { headcount: 200, label: '200 à 249 salariés' },
  32: { headcount: 250, label: '250 à 499 salariés' },
  41: { headcount: 500, label: '500 à 999 salariés' },
  42: { headcount: 1000, label: '1 000 à 1 999 salariés' },
  51: { headcount: 2000, label: '2 000 à 4 999 salariés' },
  52: { headcount: 5000, label: '5 000 à 9 999 salariés' },
  53: { headcount: 10000, label: '10 000 salariés et plus' },
});

const CATEGORIES = Object.freeze({
  PME: 'petite ou moyenne entreprise (PME)',
  ETI: 'entreprise de taille intermédiaire (ETI)',
  GE: 'grande entreprise (GE)',
});

/** Legal forms a French page states in prose, longest abbreviation first. */
const PROSE_FORMS = Object.freeze([
  ['SELURL', 'SELURL (SELARL unipersonnelle)'],
  ['SELARL', 'SELARL (société d’exercice libéral à responsabilité limitée)'],
  ['SELAS', 'SELAS (société d’exercice libéral par actions simplifiée)'],
  ['SASU', 'SASU (SAS unipersonnelle)'],
  ['EURL', 'EURL (SARL unipersonnelle)'],
  ['SARL', 'SARL (société à responsabilité limitée)'],
  ['SAS', 'SAS (société par actions simplifiée)'],
  ['SA', 'SA (société anonyme)'],
  ['SNC', 'SNC (société en nom collectif)'],
  ['SCA', 'SCA (société en commandite par actions)'],
  ['SCS', 'SCS (société en commandite simple)'],
  ['SCOP', 'SCOP (société coopérative de production)'],
  ['SCIC', 'SCIC (société coopérative d’intérêt collectif)'],
  ['SCI', 'SCI (société civile immobilière)'],
  ['SCP', 'SCP (société civile professionnelle)'],
  ['SCM', 'SCM (société civile de moyens)'],
  ['GIE', 'GIE (groupement d’intérêt économique)'],
  ['EARL', 'EARL (exploitation agricole à responsabilité limitée)'],
  ['EIRL', 'EIRL (entrepreneur individuel à responsabilité limitée)'],
]);

const FREE_MAIL =
  /@(gmail|yahoo|hotmail|outlook|orange|free|wanadoo|laposte|sfr|icloud)\./i;
const LEGAL_PAGE =
  /mentions?[-_ ]?l[eé]gales?|legal[-_ ]?notice|impressum|mentions|contact|a[-_ ]?propos|about|qui[-_ ]?sommes|equipe|team|societe|company|institutional|nous[-_ ]?connaitre/i;

const text = (value, max = 400) => {
  if (value === null || value === undefined) return null;
  const flat = String(value).replace(/\s+/g, ' ').trim();
  return flat ? flat.slice(0, max) : null;
};

const number = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

/**
 * A stored website is often what a register printed — `WWW.EXAMPLE.COM`, no
 * scheme. Crawling it needs a URL; anything that is not a host is dropped
 * rather than guessed.
 */
const webUrl = (value) => {
  const raw = text(value, 600);
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/|$)/i.test(raw))
    return `https://${raw}`;
  return null;
};

/** A post or a share link is not a company profile. */
function profileLink(value, host) {
  const url = webUrl(value);
  if (!url) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const path = parsed.pathname;
  if (
    host === 'instagram.com' &&
    /^\/(p|reel|reels|stories|tv|explore)\//.test(path)
  )
    return null;
  if (
    host === 'facebook.com' &&
    /^\/(permalink|photo|watch|reel|story|share|groups)\b/.test(path)
  )
    return null;
  if (host === 'tiktok.com' && !/^\/@[^/]+/.test(path)) return null;
  return url;
}

const decode = (value) =>
  String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+));/gi, (_, dec, hex) =>
      String.fromCharCode(dec ? Number(dec) : parseInt(hex, 16)),
    );

/** Visible text of a page: scripts, styles and tags removed. */
export function visibleText(html) {
  return decode(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  ).replace(/\s+/g, ' ');
}

export function legalFormOf(code) {
  const key = String(code || '').trim();
  if (!key) return null;
  const label = LEGAL_FORMS[key];
  return label ? { code: key, label } : { code: key, label: null };
}

export function staffBandOf(code) {
  const key = String(code || '').trim();
  if (!key) return null;
  const band = STAFF_BANDS[key];
  return band
    ? { code: key, ...band }
    : { code: key, headcount: null, label: null };
}

export function sectionOf(letter) {
  const key = String(letter || '')
    .trim()
    .toUpperCase();
  if (!key) return null;
  return NAF_SECTIONS[key] ? { code: key, label: NAF_SECTIONS[key] } : null;
}

// Name comparison belongs to nameMatch.js: the connector agent must judge
// "is this record really this company" the way the dossier does, and two
// implementations of that judgement would drift apart.
export { nameKey, nameScore } from './nameMatch.js';

/** Amount written in French or English notation, with its scale word. */
function amountOf(raw, unit) {
  let value = String(raw || '').replace(/\s/g, '');
  const comma = value.lastIndexOf(',');
  const dot = value.lastIndexOf('.');
  if (comma > -1 && dot > -1) {
    value =
      comma > dot
        ? value.replace(/\./g, '').replace(',', '.')
        : value.replace(/,/g, '');
  } else if (comma > -1) {
    value = value.replace(',', '.');
  } else if (dot > -1 && /^\d{1,3}(\.\d{3})+$/.test(value)) {
    // 10.000 is ten thousand in French, not ten.
    value = value.replace(/\./g, '');
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const scale = /milliard|billion|bn|mds/.test(String(unit || '').toLowerCase())
    ? 1_000_000_000
    : /million|\bm\b/.test(String(unit || '').toLowerCase())
      ? 1_000_000
      : /\bk\b/.test(String(unit || '').toLowerCase())
        ? 1_000
        : 1;
  return Math.round(numeric * scale);
}

const FORM_CONTEXT =
  /capital|rcs|forme\s+juridique|immatricul|si[èe]ge\s+social|soci[ée]t[ée]\s+(?:par\s+actions|à\s+responsabilit[ée])/i;

/**
 * Facts a French legal notice states and no open registry publishes:
 * share capital, RCS, VAT number, activity code, publication director.
 * @param {string} html
 * @param {string} [url]
 */
export function parseLegalNotices(html, url = null) {
  const raw = String(html || '');
  const plain = visibleText(raw);
  const found = {};

  const capital =
    /capital(?:\s*social)?\s*(?:de|:|d'un montant de)?\s*([\d][\d\s.,]{0,15}?)\s*(millions?|milliards?|mds?|k)?\s*(?:d['’]\s*)?(euros?|€|eur)\b/i.exec(
      plain,
    );
  if (capital) {
    const value = amountOf(capital[1], capital[2]);
    if (value) found.capital = { value, currency: 'EUR', url };
  }

  const form = FORM_CONTEXT.exec(plain);
  if (form) {
    const window = plain.slice(Math.max(0, form.index - 160), form.index + 400);
    for (const [abbreviation, label] of PROSE_FORMS) {
      const pattern = new RegExp(`\\b${abbreviation}\\b`);
      if (pattern.test(window)) {
        found.legalForm = { abbreviation, label, url };
        break;
      }
    }
  }

  const rcs =
    /RCS\s+([A-Za-zÀ-ÿ'’\-. ]{2,40}?)\s+(?:B\s*)?(\d{3}\s?\d{3}\s?\d{3})/.exec(
      plain,
    );
  if (rcs) {
    found.rcs = {
      city: text(rcs[1], 60),
      siren: rcs[2].replace(/\s/g, ''),
      url,
    };
  }

  const siret = /\b(\d{3}\s?\d{3}\s?\d{3}\s?\d{5})\b/.exec(plain);
  if (siret) found.siret = { value: siret[1].replace(/\s/g, ''), url };

  const vat = /\bFR\s?(\d{2})\s?(\d{3})\s?(\d{3})\s?(\d{3})\b/i.exec(plain);
  if (vat) found.vat = { value: `FR${vat[1]}${vat[2]}${vat[3]}${vat[4]}`, url };

  const ape =
    /(?:code\s+)?(?:APE|NAF)\s*:?\s*(\d{2})\s?[.\s]?\s?(\d{2})\s?([A-Z])/.exec(
      plain,
    );
  if (ape) found.naf = { code: `${ape[1]}.${ape[2]}${ape[3]}`, url };

  const director =
    /directeur\s+de\s+la\s+publication\s*:?\s*([A-ZÀ-Ý][\p{L}'’\- ]{2,60})/iu.exec(
      plain,
    );
  if (director)
    found.publicationDirector = {
      name: text(director[1].replace(/[\s,;:.-]+$/, ''), 80),
      url,
    };

  const emails = new Set();
  for (const email of plain.match(
    /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi,
  ) || [])
    if (!/\.(png|jpe?g|gif|webp|svg|css|js)$/i.test(email))
      emails.add(email.toLowerCase());
  if (emails.size)
    found.emails = {
      values: [...emails].filter((value) => !FREE_MAIL.test(value)).slice(0, 3),
      url,
    };

  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1];
  const description =
    /<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]*content=["']([^"']+)["']/i.exec(
      raw,
    )?.[1] ||
    /<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property)=["'](?:description|og:description)["']/i.exec(
      raw,
    )?.[1];
  if (title) found.title = { value: text(decode(title), 200), url };
  if (description)
    found.description = { value: text(decode(description), 400), url };

  return found;
}

/** Internal pages worth one more request: legal notice, contact, about. */
export function legalPagesIn(html, baseUrl) {
  const pages = [];
  const seen = new Set();
  const pattern = /<a[^>]+href=["']([^"'#>]+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi;
  let match;
  while ((match = pattern.exec(String(html || '')))) {
    let url;
    try {
      url = new URL(match[1], baseUrl || undefined);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    const base = new URL(baseUrl || url.toString());
    if (url.hostname !== base.hostname) continue;
    const label = visibleText(match[2]);
    if (!LEGAL_PAGE.test(url.pathname) && !LEGAL_PAGE.test(label)) continue;
    const key = url.toString().replace(/\/$/, '');
    if (seen.has(key) || key === baseUrl?.replace(/\/$/, '')) continue;
    seen.add(key);
    pages.push(key);
    if (pages.length >= 4) break;
  }
  return pages;
}

const PLATFORMS = Object.freeze({
  googleMaps: /(?:google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|goo\.gl\/maps)/i,
  tripadvisor:
    /tripadvisor\.[a-z.]+\/(?:Restaurant_Review|Hotel_Review|Attraction_Review|ShowUserReviews|Profile)/i,
  linkedin: /linkedin\.com\/(?:company|in|school|showcase)\//i,
  facebook: /facebook\.com\/(?!sharer|dialog|plugins|tr)/i,
  instagram: /instagram\.com\/[A-Za-z0-9_.]/i,
  youtube: /youtube\.com\/(?:channel|c\/|user\/|@)/i,
  twitter: /(?:twitter|x)\.com\/[A-Za-z0-9_]{2,}/i,
  tiktok: /tiktok\.com\/@/i,
  wikipedia: /wikipedia\.org\/wiki\//i,
  crunchbase: /crunchbase\.com\/organization\//i,
});

const searchUrl = (base, query) =>
  `${base}${encodeURIComponent(String(query || '').trim())}`;

/**
 * Every public page this company has, each with how it was obtained.
 *
 * `kind: 'profile'` means the URL was seen — on the company's own page or in a
 * search result for its name. `kind: 'search'` is a query on the platform, not
 * a claim that the account exists.
 */
export function linksFor(company, { searchResults = [], facts = null } = {}) {
  const links = {};
  const found = new Map();
  for (const result of searchResults) {
    const url = text(result?.url, 600);
    if (!url) continue;
    for (const [key, pattern] of Object.entries(PLATFORMS))
      if (!found.has(key) && pattern.test(url)) found.set(key, url);
  }
  if (facts?.socials)
    for (const [key, value] of Object.entries(facts.socials))
      if (value && !found.has(key)) found.set(key, value);

  for (const key of Object.keys(PLATFORMS)) {
    if (found.has(key)) {
      links[key] = {
        url: found.get(key),
        kind: 'profile',
        label: 'profil public',
      };
    }
  }

  const place = [
    company?.name,
    company?.address || company?.city,
    company?.country,
  ]
    .filter(Boolean)
    .join(' ');
  if (!links.googleMaps)
    links.googleMaps = {
      url: searchUrl('https://www.google.com/maps/search/?api=1&query=', place),
      kind: 'search',
      label: 'recherche Google Maps (adresse)',
    };
  if (!links.tripadvisor)
    links.tripadvisor = {
      url: searchUrl(
        'https://www.tripadvisor.fr/Search?q=',
        [company?.name, company?.city].filter(Boolean).join(' '),
      ),
      kind: 'search',
      label: 'recherche Tripadvisor',
    };
  if (!links.linkedin)
    links.linkedin = {
      url: searchUrl(
        'https://www.linkedin.com/search/results/companies/?keywords=',
        company?.name,
      ),
      kind: 'search',
      label: 'recherche LinkedIn (entreprises)',
    };
  links.linkedinPeople = {
    url: searchUrl(
      'https://www.linkedin.com/search/results/people/?keywords=',
      [company?.name, company?.city].filter(Boolean).join(' '),
    ),
    kind: 'search',
    label: 'recherche LinkedIn (personnes)',
  };
  if (company?.siren || company?.sourceId?.length === 9)
    links.registry = {
      url: `https://annuaire-entreprises.data.gouv.fr/entreprise/${company.siren || company.sourceId}`,
      kind: 'profile',
      label: 'fiche officielle Annuaire des entreprises',
    };
  return links;
}

/**
 * The identity block a connector answer gives, copied field by field.
 *
 * Nothing here is inferred: every value was read at the path the connector
 * agent learned, from an endpoint that answered without an account. A field the
 * register does not publish stays null and appears in the dossier's `missing`.
 */
export function identityFromConnector(result, company = {}) {
  // A register read on one company only proves that one read. Until a second
  // company of the same country comes back through the same recipe, the
  // identity is not retained: level 0 stays open with the reason.
  if (result?.crossChecked === false) return null;
  const fields = result?.fields || {};
  const registration = text(fields.registration, 40);
  const kind = result?.registrationKind || null;
  const employees = number(fields.employees);
  const legalFormCode =
    fields.legalForm && /^\d{3,4}$/.test(String(fields.legalForm))
      ? String(fields.legalForm)
      : null;
  const activityCode =
    fields.activity && /^[0-9]{2}[0-9A-Z.]{0,6}$/i.test(String(fields.activity))
      ? String(fields.activity)
      : null;
  const officers = Array.isArray(fields.officers)
    ? fields.officers
        .map((person) => ({
          name: text(person.name, 160),
          role: text(person.role, 120),
          birthYear: null,
          kind: null,
          siren: null,
        }))
        .filter((person) => person.name)
    : [];
  const capital = number(fields.capital);
  return {
    connector: result?.steps?.find((step) => step.matched)?.source || null,
    registryUrl: result?.sources?.[0]?.url || null,
    legalName: text(fields.name, 400),
    registration,
    registrationKind: kind,
    siren: kind === 'SIREN' ? registration : null,
    siret: null,
    vat: text(fields.vat, 20),
    legalForm: fields.legalForm
      ? {
          code: legalFormCode,
          label: legalFormCode
            ? LEGAL_FORMS[legalFormCode] || null
            : text(fields.legalForm, 160),
        }
      : null,
    naf: fields.activity
      ? {
          code: activityCode,
          section: activityCode
            ? sectionOf(activityCode.slice(0, 2))
            : null,
        }
      : null,
    category: null,
    staff: employees
      ? {
          headcount: employees,
          label: employees + (employees > 1 ? ' salariés' : ' salarié'),
        }
      : null,
    staffYear: null,
    founded: number(fields.founded),
    status: text(fields.status, 120),
    establishments: null,
    address: text(fields.address, 500),
    postalCode: text(fields.postalCode, 24),
    city: text(fields.city, 160),
    region: text(fields.region, 160),
    department: null,
    country: text(fields.country || company.country, 3),
    lat: null,
    lon: null,
    website: text(fields.website, 600),
    phone: text(fields.phone, 80),
    email: text(fields.email, 200),
    officers,
    employees,
    capitalAmount: capital ? { value: capital, currency: null } : null,
    finance: null,
  };
}

/**
 * Assemble a dossier from what was gathered. Pure: no network, no clock beyond
 * `at`, so the shape can be pinned by tests.
 */
export function buildDossier({
  company = {},
  registry = null,
  connector = null,
  pages = [],
  searchResults = [],
  notes = [],
  at = Date.now(),
} = {}) {
  const notices = pages
    .map((page) => parseLegalNotices(page.text, page.url))
    .reduce((merged, found) => ({ ...found, ...merged }), {});
  const identity = registry || {};
  const legalForm = identity.legalForm?.label
    ? identity.legalForm
    : notices.legalForm
      ? { code: null, label: notices.legalForm.label }
      : null;
  const capital = notices.capital || null;
  const home = pages[0] || null;
  const facts = home ? parseLegalNotices(home.text, home.url) : {};
  const links = linksFor(
    {
      ...company,
      siren: identity.siren || company.siren,
      address: identity.address || company.address,
      city: identity.city || company.city,
    },
    { searchResults, facts },
  );
  const socials = {
    linkedin:
      links.linkedin?.kind === 'profile'
        ? links.linkedin.url
        : webUrl(company.linkedin),
    facebook: profileLink(
      links.facebook?.url || company.facebook,
      'facebook.com',
    ),
    instagram: profileLink(
      links.instagram?.url || company.instagram,
      'instagram.com',
    ),
    youtube: webUrl(links.youtube?.url || company.youtube),
    twitter: webUrl(links.twitter?.url || company.twitter),
    tiktok: profileLink(links.tiktok?.url || company.tiktok, 'tiktok.com'),
  };
  const officers = identity.officers?.length
    ? identity.officers
    : notices.publicationDirector?.name
      ? [
          {
            name: notices.publicationDirector.name,
            role: 'Directeur de la publication (mentions légales)',
            kind: 'personne physique',
            birthYear: null,
            siren: null,
          },
        ]
      : [];

  const dossier = {
    version: 1,
    builtAt: at,
    company: {
      id: company.id || null,
      name: text(company.name, 400),
      demo: Boolean(company.demo),
    },
    identity: {
      legalName: identity.legalName || company.legalName || null,
      siren: identity.siren || notices.rcs?.siren || company.siren || null,
      siret: identity.siret || notices.siret?.value || company.siret || null,
      vat: notices.vat?.value || company.vat || null,
      legalForm,
      capital,
      naf:
        identity.naf ||
        (notices.naf ? { code: notices.naf.code, section: null } : null),
      category: identity.category || null,
      staff: identity.staff || null,
      staffYear: identity.staffYear || null,
      founded: identity.founded || company.founded || null,
      status: identity.status || company.status || null,
      registration: identity.registration || company.registration || null,
      // Which learned register answered: evidence, so a reader can re-open it.
      connector: identity.connector || null,
      registryUrl: identity.registryUrl || null,
      registrationKind:
        identity.registrationKind || company.registrationKind || null,
      employees: identity.employees ?? company.employees ?? null,
      region: identity.region || company.region || null,
      website: identity.website || company.website || null,
      phone: identity.phone || company.phone || null,
      email: identity.email || company.email || null,
      establishments: identity.establishments || null,
      rcs: notices.rcs || null,
      address: identity.address || company.address || null,
      postalCode: identity.postalCode || company.postalCode || null,
      city: identity.city || company.city || null,
      country: company.country || null,
      lat: identity.lat ?? company.lat ?? null,
      lon: identity.lon ?? company.lon ?? null,
    },
    activity: {
      summary: notices.description?.value || company.description || null,
      title: notices.title?.value || null,
      nafCode: identity.naf?.code || notices.naf?.code || company.naf || null,
      section: identity.naf?.section?.label || null,
      products: text(company.products, 1200),
      services: text(company.services, 1200),
      declaredSector: company.sector || null,
      declaredSubsector: company.subsector || null,
    },
    people: officers,
    contact: {
      website: webUrl(company.website) || webUrl(home?.url),
      phone: company.phone || null,
      email:
        (notices.emails?.values || []).find(
          (value) => !FREE_MAIL.test(value),
        ) ||
        (notices.emails?.values || [])[0] ||
        company.email ||
        null,
      socials,
    },
    finance: identity.finance || {
      revenue: company.revenue ?? null,
      currency: company.revenueCurrency || null,
      year: company.revenueYear || null,
      basis: company.revenueBasis || null,
    },
    links,
    sources: [
      ...(connector?.sources?.length
        ? connector.sources
        : identity.registryUrl
          ? [
              {
                label: `Registre officiel (${identity.connector || 'connecteur appris'})`,
                url: identity.registryUrl,
              },
            ]
          : []),
      ...pages.map((page) => ({
        label: 'Page de l’entreprise',
        url: page.url,
      })),
      ...(searchResults.length
        ? [
            {
              label: `Recherche web (${searchResults.length} résultat(s))`,
              url: searchResults[0]?.url || null,
            },
          ]
        : []),
    ].filter((source) => source && source.url),
    missing: [],
    notes,
  };

  const needs = [
    [
      !dossier.identity.siren,
      'identifiant légal (SIREN/SIRET)',
      'aucun registre ne l’a confirmé pour ce nom',
    ],
    [
      !dossier.identity.legalForm?.label,
      'forme juridique',
      'ni registre ni mentions légales',
    ],
    [
      !dossier.identity.capital,
      'capital social',
      'seules les mentions légales ou le RCS le publient',
    ],
    [
      !dossier.identity.staff,
      'effectif',
      'tranche INSEE absente et aucun chiffre publié sur la page',
    ],
    [
      !dossier.people.length,
      'dirigeants',
      'le registre ne les expose pas pour ce pays',
    ],
    [!dossier.contact.email, 'e-mail de contact', 'aucune adresse publiée'],
    [!dossier.contact.phone, 'téléphone', 'aucun numéro publié'],
    [
      dossier.links.linkedin?.kind !== 'profile',
      'fiche LinkedIn vérifiée',
      'aucun profil trouvé : le lien fourni est une recherche',
    ],
    [
      dossier.links.googleMaps?.kind !== 'profile',
      'fiche Google Maps vérifiée',
      'aucun lieu trouvé : le lien fourni cherche l’adresse',
    ],
    [
      dossier.links.tripadvisor?.kind !== 'profile',
      'fiche Tripadvisor vérifiée',
      'aucun établissement trouvé : le lien fourni est une recherche',
    ],
    [!dossier.finance.revenue, 'chiffre d’affaires', 'non publié publiquement'],
  ];
  dossier.missing = needs
    .filter(([condition]) => condition)
    .map(([, field, reason]) => ({ field, reason }));
  dossier.score = Math.round(
    ((needs.length - dossier.missing.length) / needs.length) * 100,
  );
  dossier.levels = dossierLevelReport({
    dossier,
    connector,
    pages,
    searchResults: searchResults || [],
  });
  return dossier;
}

/**
 * The stored fields a dossier settles, as the store speaks them.
 * Only empty fields are filled: a dossier never overwrites what a stronger
 * source already established.
 */
export function dossierPatch(dossier, company = {}) {
  if (!dossier) return {};
  const patch = {};
  const fill = (key, value) => {
    if (value === null || value === undefined || value === '') return;
    const current = company[key];
    if (current !== null && current !== undefined && current !== '') return;
    patch[key] = value;
  };
  const identity = dossier.identity || {};
  fill('siren', identity.siren);
  fill('siret', identity.siret);
  fill('vat', identity.vat);
  // A LEI is global, a CNPJ is national: when a row only carried the LEI and a
  // national register now answers, the national number takes its place instead
  // of being blocked by "never overwrite".
  const currentRegistration = company.registration;
  const replacesLei =
    identity.registration &&
    (!currentRegistration ||
      (String(company.registrationKind || '').toUpperCase() === 'LEI' &&
        identity.registrationKind !== 'LEI'));
  if (replacesLei) {
    patch.registration = identity.registration;
    if (identity.registrationKind)
      patch.registrationKind = identity.registrationKind;
  } else {
    fill('registration', identity.registration);
    fill('registrationKind', identity.registrationKind);
  }
  fill('status', identity.status);
  fill('legalForm', identity.legalForm?.label || null);
  fill('legalCapital', identity.capital?.value ?? null);
  fill('legalCapitalCurrency', identity.capital?.currency || null);
  fill('naf', identity.naf?.code || dossier.activity?.nafCode || null);
  if (!company.industry && (dossier.activity?.section || identity.naf?.code))
    patch.industry = [identity.naf?.code, dossier.activity?.section]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 160);
  fill('employees', identity.staff?.headcount ?? null);
  fill('employeesBand', identity.staff?.label || null);
  fill('founded', identity.founded);
  fill('address', identity.address);
  fill('city', identity.city);
  fill('postalCode', identity.postalCode);
  fill('lat', identity.lat ?? null);
  fill('lon', identity.lon ?? null);
  fill('phone', dossier.contact?.phone || null);
  fill('email', dossier.contact?.email || null);
  fill('website', dossier.contact?.website || null);
  fill('description', dossier.activity?.summary || null);
  fill('facebook', dossier.contact?.socials?.facebook || null);
  fill('instagram', dossier.contact?.socials?.instagram || null);
  fill('linkedin', dossier.contact?.socials?.linkedin || null);
  fill('twitter', dossier.contact?.socials?.twitter || null);
  fill('tiktok', dossier.contact?.socials?.tiktok || null);
  fill('youtube', dossier.contact?.socials?.youtube || null);
  if (!company.mapsUrl && dossier.links?.googleMaps?.url)
    patch.mapsUrl = dossier.links.googleMaps.url;
  if (!company.tripadvisor && dossier.links?.tripadvisor?.url)
    patch.tripadvisor = dossier.links.tripadvisor.url;
  if (dossier.people?.length && !company.director)
    patch.director = dossier.people
      .slice(0, 4)
      .map((person) => [person.name, person.role].filter(Boolean).join(' — '))
      .join(' · ')
      .slice(0, 300);
  if (dossier.finance?.basis === 'reported' && dossier.finance.revenue) {
    if (company.revenue == null) patch.revenue = dossier.finance.revenue;
    if (!company.revenueCurrency)
      patch.revenueCurrency = dossier.finance.currency;
    if (!company.revenueYear && dossier.finance.year)
      patch.revenueYear = dossier.finance.year;
    if (company.revenueBasis !== 'reported') patch.revenueBasis = 'reported';
  }
  patch.people = dossier.people || [];
  patch.dossier = dossier;
  patch.dossierAt = dossier.builtAt;
  return patch;
}

/**
 * Gather one company's dossier from the public web.
 *
 * Bounded on purpose: one homepage, at most four internal pages, one registry
 * query and two search queries. A click must not turn into a crawl.
 */
export async function researchCompany(
  company,
  {
    signal,
    search = null,
    fetchPage = null,
    home = null,
    searchResults = null,
    smith = null,
    // Homepage plus two internal pages is enough for a legal notice and a
    // contact page; a fourth request only makes a hung site cost more.
    maxPages = 3,
    at = Date.now(),
  } = {},
) {
  const getPage =
    fetchPage || ((url, options) => fetchPublicText(url, options));
  const notes = [];
  const pages = [];

  const load = async (url) => {
    try {
      const response = await getPage(url, { signal, timeoutMs: 7000 });
      const body = typeof response === 'string' ? response : response.text;
      if (!body) return null;
      const resolved = (typeof response === 'object' && response.url) || url;
      return { url: resolved, text: body };
    } catch (error) {
      const reason =
        error.code === 23 || error.name === 'TimeoutError'
          ? 'délai dépassé'
          : error.code || error.name || error.message;
      notes.push(`${url}: ${reason}`);
      return null;
    }
  };

  const homepageUrl = webUrl(home?.url) || webUrl(company?.website);
  let homePage = null;
  if (home?.text) homePage = { url: homepageUrl, text: home.text };
  else if (homepageUrl) homePage = await load(homepageUrl);
  if (homePage) pages.push(homePage);

  const extra = homePage
    ? legalPagesIn(homePage.text, homePage.url).slice(
        0,
        Math.max(0, maxPages - 1),
      )
    : [];
  for (const url of extra) {
    const page = await load(url);
    if (page) pages.push(page);
  }

  // Level 0 is whatever connector the agent learned for this country. There is
  // no per-country branch here on purpose: a country without a learned recipe
  // has no level 0, and the dossier says so instead of guessing an identity.
  let registry = null;
  let connector = null;
  const country = String(company?.country || '').toUpperCase();
  if (smith) {
    try {
      const recipe = await smith.ensure(country);
      if (recipe) {
        connector = await runConnector(recipe, company, { timeoutMs: 20_000 });
        registry = identityFromConnector(connector, company);
        if (connector.crossChecked === false)
          notes.push(
            `Registre : ${connector.error} — identité non retenue tant que la recette n’est pas recoupée.`,
          );
        else if (!connector.fields?.name && !connector.fields?.registration)
          notes.push(
            'Registre : la réponse ne contient ni nom ni numéro d’enregistrement exploitable.',
          );
      } else {
        notes.push(
          `Registre : aucun connecteur appris pour ${country || 'ce pays'} — aucun registre ouvert sans compte n’a confirmé une fiche du livre.`,
        );
      }
    } catch (error) {
      notes.push(
        `Registre : ${String(error.code || error.message || error).slice(0, 160)}`,
      );
    }
  } else {
    notes.push('Registre : aucun agent connecteur branché sur cette instance.');
  }

  let results = searchResults;
  if (!Array.isArray(results)) {
    results = [];
    if (search) {
      const place = [company?.city, company?.country].filter(Boolean).join(' ');
      const queries = [
        `"${company?.name}" ${place}`.trim(),
        `"${company?.name}" linkedin OR tripadvisor OR "${place}" avis`,
      ];
      for (const query of queries) {
        try {
          const answer = await search(query, { limit: 8 });
          results.push(...(answer?.results || []));
        } catch (error) {
          notes.push(`Recherche : ${error.message}`);
        }
      }
    }
  }

  const dossier = buildDossier({
    company,
    connector,
    registry,
    pages,
    searchResults: results,
    notes,
    at,
  });
  return dossier;
}
