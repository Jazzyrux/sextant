/**
 * The nautical reasoning of W01 and W02: one bounded question in, one short
 * answer with one evidence card per decisive claim, plus the explicit unknowns,
 * the data date, the answer date, the origin count and the corrections.
 *
 * This module is pure: no network, no DOM, no file read. The caller supplies
 * the wreck records, the register and the state of the data. The same call
 * gives the same answer for the same inputs.
 *
 * The honesty rules of the waves live here:
 * - `lie` needs a register entry for this wreck. The only register entry in
 *   this instance is a fixture, so a linked answer always says "fixture".
 *   `chain/AU/` documents the real ASIC dataset, but no dataset is installed.
 * - Without a real register the link is `inconnu`, never `non-lie`: not
 *   established is not the same as excluded.
 * - A source whose redistribution right is not established shows its
 *   provenance, never its raw value.
 * - W02: the data date and the answer date are two separate fields. A copy of
 *   an origin is not an independent origin. A correction keeps the original
 *   assertion, dated, and adds the new one, dated.
 */
import { DOMAIN, STATES } from './states.js';
import versionsFile from '../../data/nautique/versions.json' with { type: 'json' };
import correctionsFile from '../../data/nautique/corrections.json' with { type: 'json' };

const EXTRACT_ID = 'data/nautique/australia-wrecks.json';
const ANSWER_MAX = 300;

const VERSIONS = Object.freeze(
  (versionsFile.versions ?? []).map((version) => Object.freeze({ ...version })),
);
const CORRECTIONS = Object.freeze(
  (correctionsFile.corrections ?? []).map((entry) => Object.freeze({ ...entry })),
);

/**
 * Origin groups. `independent: false` means the group cannot support a second,
 * independent confirmation. A copy names the origin it copies.
 */
const ORIGIN_GROUPS = Object.freeze({
  wikidata: {
    label: // i18n-ignore: nom de source affiché tel quel
    'Wikidata',
    kind: 'jeu de données public',
    independent: true,
    date: '2026-12-09',
  },
  'live-route': {
    label: // i18n-ignore: nom de source affiché tel quel
    'Route /api/shipwrecks',
    kind: 'copie de la même origine',
    independent: false,
    copyOf: 'wikidata',
    date: '2026-12-09',
  },
  'asic-dossier': {
    label: // i18n-ignore: nom de source affiché tel quel
    'Dossier chain/AU (ASIC)',
    kind: 'dossier documentaire',
    independent: true,
    date: '2026-12-09',
  },
  fixture: {
    label: // i18n-ignore: nom de source affiché tel quel
    'Fixture de démonstration',
    kind: 'fiction marquée',
    independent: false,
    date: '2026-12-09',
  },
  'rapport-verification': {
    label: // i18n-ignore: nom de source affiché tel quel
    'Rapport de vérification W01',
    kind: 'rapport interne daté',
    independent: true,
    date: '2026-12-09',
  },
  'source-inconnue': {
    label: // i18n-ignore: nom de source affiché tel quel
    'Source inconnue',
    kind: 'inconnue',
    independent: false,
    date: 'inconnu',
  },
});

/** Wikidata and EMODnet are the two live sources of the shipwrecks layer. */
const SOURCE_CATALOG = Object.freeze({
  wikidata: {
    name: 'Wikidata Query Service',
    law: 'CC0 1.0 — domaine public volontaire',
    license: 'CC0-1.0',
    url: 'https://query.wikidata.org/',
    access: 'public',
    redistribution: 'établi',
    learning: 'établi',
  },
  emodnet: {
    name: 'EMODnet Human Activities — Cultural Heritage (Ship wrecks)',
    law: 'CC BY 4.0 — attribution',
    license: 'CC BY 4.0',
    url: 'https://emodnet.ec.europa.eu/en/human-activities',
    access: 'public',
    redistribution: 'établi',
    learning: 'a_qualifier',
  },
  unknown: {
    name: 'Source non identifiée',
    law: 'inconnu',
    license: 'inconnu',
    url: null,
    access: 'inconnu',
    redistribution: 'inconnu',
    learning: 'inconnu',
  },
});

/** Ship prefixes that name no vessel on their own. */
const PREFIXES = [
  'hmhs',
  'hmas',
  'hmvs',
  'hmts',
  'hmt',
  'hms',
  'sms',
  'uss',
  'rms',
  'ahs',
  'mv',
  'ms',
  'ss',
  'the',
];

/**
 * A single word that is also a place name in the extract region. "Sydney"
 * alone in a weather question must not select HMAS Sydney.
 */
const AMBIGUOUS_PLACES = new Set([
  'sydney',
  'adelaide',
  'australia',
  'perth',
  'hobart',
  'darwin',
  'brisbane',
  'melbourne',
  'canberra',
  'townsville',
  'rockingham',
  'fremantle',
]);

/** Words that make the question nautical, even without a known vessel. */
const ANCHORS = [
  'navire',
  'navires',
  'bateau',
  'bateaux',
  'epave',
  'epaves',
  'naufrage',
  'naufrages',
  'maritime',
  'ship',
  'ships',
  'vessel',
  'vessels',
  'wreck',
  'wrecks',
  'marin',
  'flotte',
  'imo',
  'ais',
  'asic',
  'acn',
  'abn',
  'registre australien',
  'societe australienne',
  'coule',
  'couler',
  'sombre',
  'sink',
  'sank',
  'disparu',
  'perdu',
];

/** Topics this domain refuses. Each one is a label shown in the refusal. */
const OUT_TOPICS = [
  {
    // i18n-ignore: page française autonome du parcours W01
    label: 'la météo',
    test: (q) =>
      /\b(meteo|pluie|neige|temperature|climat|previsions?)\b/.test(q) ||
      q.includes('quel temps'),
  },
  {
    // i18n-ignore: page française autonome du parcours W01
    label: 'les vols et les aéroports',
    test: (q) => /\b(avion|avions|vol|vols|aeroport|aeroports|flight|airport)\b/.test(q),
  },
  {
    // i18n-ignore: page française autonome du parcours W01
    label: 'les marchés financiers',
    test: (q) =>
      /\b(bourse|bitcoin|crypto|ethereum|nasdaq|dollar|euro)\b/.test(q) ||
      q.includes('cours de l action') ||
      q.includes('cours de laction'),
  },
  {
    // i18n-ignore: page française autonome du parcours W01
    label: 'la cuisine',
    test: (q) => /\b(recette|recettes|cuisine|pavlova|plat|repas)\b/.test(q),
  },
  {
    // i18n-ignore: page française autonome du parcours W01
    label: 'la population',
    test: (q) => /\b(population|habitants|demographie|recensement)\b/.test(q),
  },
  {
    // i18n-ignore: page française autonome du parcours W01
    label: 'les transports terrestres',
    test: (q) => /\b(train|trains|metro|bus|tram)\b/.test(q),
  },
  {
    // i18n-ignore: page française autonome du parcours W01
    label: 'la santé',
    test: (q) => /\b(sante|medecin|medecins|hopital|symptome|maladie|vaccin)\b/.test(q),
  },
  {
    // i18n-ignore: page française autonome du parcours W01
    label: 'la politique',
    test: (q) =>
      /\b(election|elections|president|premier ministre|politique|gouvernement)\b/.test(q),
  },
  {
    // i18n-ignore: page française autonome du parcours W01
    label: 'le sport',
    test: (q) => /\b(match|football|rugby|cricket|tennis|sport)\b/.test(q),
  },
  {
    // i18n-ignore: page française autonome du parcours W01
    label: "l'économie",
    test: (q) => /\b(pib|economie|economique|croissance|inflation|chomage)\b/.test(q),
  },
];

/** Lowercase, accents removed, punctuation turned into single spaces. */
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The name of a vessel as a comparison key: no prefix, no punctuation. */
export function vesselKey(name) {
  const normalized = normalizeText(name).replace(/\([^)]*\)/g, ' ');
  const words = normalized.split(' ').filter(Boolean);
  while (words.length > 1 && PREFIXES.includes(words[0])) words.shift();
  return words.join(' ').trim();
}

function hasAnchor(question) {
  const q = normalizeText(question);
  return ANCHORS.some(
    (anchor) =>
      q === anchor ||
      q.includes(` ${anchor} `) ||
      q.startsWith(`${anchor} `) ||
      q.endsWith(` ${anchor}`),
  );
}

function hasShipPrefix(rawQuestion) {
  return /\b(hmhs|hmas|hmvs|hmts|hmt|hms|sms|uss|rms|ahs|ss|mv|ms)\b/i.test(
    String(rawQuestion ?? ''),
  );
}

/** A question about a company, not about a wreck. */
function asksCompany(rawQuestion) {
  const text = String(rawQuestion ?? '');
  const explicit = /\b(pty\.?\s*ltd|limited|ltd|inc\.?|proprietary)\b/i.test(text);
  const named = /(?:entreprise|soci[eé]t[eé])\s+[A-ZÀ-ÖØ-Ý]/.test(text);
  return (explicit || named) && !hasAnchor(text) && !hasShipPrefix(text);
}

/**
 * A question about who owns the ship now. The fixture never answers it: a
 * demonstration link says nothing about present ownership.
 */
function asksCurrentOwner(rawQuestion) {
  const q = normalizeText(rawQuestion);
  const owner =
    /\b(possede|appartient|detient|proprietaire|proprietaires|owner|owns)\b/.test(q);
  return (
    owner &&
    (/\baujourd|\bactuel|\bactuelle|\bmaintenant|\bnow\b/.test(q) ||
      q.includes('societe'))
  );
}

/** A count of registered Australian companies, which the ASIC game holds. */
function asksRegisterCount(rawQuestion) {
  const q = normalizeText(rawQuestion);
  return (
    /\bsocietes?\b/.test(q) && /australi/.test(q) && /\b(combien|nombre)\b/.test(q)
  );
}

/** A count of the wrecks the extract holds, not of all Australian wrecks. */
function asksWreckCount(rawQuestion) {
  const q = normalizeText(rawQuestion);
  return (
    /\b(combien|nombre)\b/.test(q) &&
    /\b(epaves?|navires?|bateaux|enregistrements?|wrecks?)\b/.test(q) &&
    !/\bsocietes?\b/.test(q)
  );
}

/** The date of the data used, or of the extract. */
function asksExtractDate(rawQuestion) {
  const q = normalizeText(rawQuestion);
  return (
    /\bdate\b/.test(q) &&
    /\b(extrait|donnees|releve|relevee|version)\b/.test(q) &&
    !/\bnaufrage\b/.test(q)
  );
}

/** How many origins support the conclusion. */
function asksOrigins(rawQuestion) {
  const q = normalizeText(rawQuestion);
  return (
    (q.includes('origine') || q.includes('origines')) &&
    (/\b(combien|nombre|soutenir|soutiennent|soutient)\b/.test(q) ||
      q.includes('sources independantes'))
  );
}

/** Compare the answer of two dated versions. */
function asksHistory(rawQuestion) {
  const q = normalizeText(rawQuestion);
  return (
    q.includes('compare') ||
    q.includes('comparer') ||
    q.includes('deux versions') ||
    (q.includes('difference') && (q.includes('version') || q.includes('hier'))) ||
    (q.includes('change') && q.includes('version'))
  );
}

/** A correction question, about the register link or the ASIC claim. */
function asksCorrection(rawQuestion) {
  const q = normalizeText(rawQuestion);
  return q.includes('correction') || q.includes('corrige');
}

/** Facts about the ship that this bounded journey does not handle at all. */
function asksOtherFact(rawQuestion) {
  const q = normalizeText(rawQuestion);
  return /\b(construit|construction|lance|retrouve|retrouvee|decouvert|decouverte|renfloue|cargaison|equipage|assurance|proprietaire|capitaine)\b/.test(
    q,
  );
}

/** A question about where the wreck lies, not about its register link. */
function asksLocation(rawQuestion) {
  const q = normalizeText(rawQuestion);
  return (
    /\b(ou|position|coordonnees|latitude|longitude|localisation|situe|situee)\b/.test(q) ||
    q.includes('se trouve') ||
    q.includes('pres de') ||
    q.includes('gps')
  );
}

function quotedName(rawQuestion) {
  const match = /[«"“']([^»"”']{2,80})[»"”']/.exec(String(rawQuestion ?? ''));
  return match ? match[1].trim() : null;
}

/** The name a question gives when no known record matches it. */
function namedVessel(rawQuestion) {
  const match =
    /(?:navire|épave|epave|bateau|vessel|ship)\s+(?:(?:du|de la|de l’|de l'|des|d’|d'|de)\s+)?(?:«\s*|"\s*)?([A-ZÀ-ÖØ-Ý][\p{L}\p{N}'’.-]*(?:\s+[A-ZÀ-ÖØ-Ý][\p{L}\p{N}'’.-]*)*)/u.exec(
      String(rawQuestion ?? ''),
    );
  if (!match) return null;
  const name = match[1].trim().replace(/[.,;:!?]+$/, '');
  if (/^(ce|cette|le|la|les|un|une|quel|quelle|quels|quelles|est|il|elle)$/i.test(name))
    return null;
  return name;
}

function containsPhrase(questionWords, keyWords) {
  if (!keyWords.length) return false;
  for (let i = 0; i + keyWords.length <= questionWords.length; i += 1) {
    let same = true;
    for (let j = 0; j < keyWords.length; j += 1) {
      if (questionWords[i + j] !== keyWords[j]) {
        same = false;
        break;
      }
    }
    if (same) return true;
  }
  return false;
}

/** The longest known vessel name in the question, or null. */
function findRecord(rawQuestion, records) {
  const q = normalizeText(rawQuestion);
  const words = q.split(' ').filter(Boolean);
  let best = null;
  for (const record of records) {
    const key = vesselKey(record?.name);
    const keyWords = key.split(' ').filter(Boolean);
    if (!key || key.length < 3 || !keyWords.length) continue;
    if (!containsPhrase(words, keyWords)) continue;
    if (
      AMBIGUOUS_PLACES.has(key) &&
      !hasShipPrefix(rawQuestion) &&
      !hasAnchor(rawQuestion)
    )
      continue;
    if (!best || key.length > best.key.length) best = { record, key };
  }
  return best ? best.record : null;
}

/** "7 979": a plain count with a thin space, never a computed total. */
function countFr(value) {
  return String(value ?? 'inconnu').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function parseIso(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function versionDateOf(dataState) {
  const iso = parseIso(dataState?.fetchedAt);
  return iso ? iso.slice(0, 10) : 'inconnu';
}

/** "9 décembre 2026 à 07:47 UTC", or the raw value when unparseable. */
export function formatDateFr(value) {
  const iso = parseIso(value);
  if (!iso) return String(value ?? 'inconnu');
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
  const time = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(date);
  return `${day} à ${time} UTC`;
}

function sourceFor(record, dataState) {
  const base = SOURCE_CATALOG[record?.source] ?? SOURCE_CATALOG.unknown;
  const override =
    record?.rights && typeof record.rights === 'object' ? record.rights : {};
  const versionDate = versionDateOf(dataState);
  return {
    name: base.name,
    law: base.law,
    versionDate,
    license: base.license,
    url: record?.url ?? base.url,
    access: override.access ?? base.access,
    redistribution: override.redistribution ?? base.redistribution,
    learning: override.learning ?? base.learning,
  };
}

/**
 * Hide a value when its source does not establish the right to redistribute
 * it. The provenance stays: that is the point of the card.
 */
export function applyRights(claim) {
  if (!claim || typeof claim !== 'object') return claim;
  if (claim.source?.redistribution === 'établi') return claim;
  const right = claim.source?.redistribution ?? 'inconnu';
  return {
    ...claim,
    value: null,
    mask: {
      reason:
        `Droit de redistribution ${right} pour « ${claim.source?.name ?? 'source inconnue'} » : ` +
        'valeur masquée, provenance conservée.',
    },
  };
}

function makeClaim(fields) {
  return applyRights({
    id: fields.id,
    text: fields.text,
    valueLabel: fields.valueLabel,
    value: fields.value ?? null,
    identifier: fields.identifier ?? null,
    source: fields.source,
    state: fields.state,
    mask: null,
    unknown: fields.unknown ?? null,
    origins: Array.isArray(fields.origins) ? [...fields.origins] : ['source-inconnue'],
  });
}

function limit(text, max = ANSWER_MAX) {
  const value = String(text ?? '').trim();
  return value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`;
}

function vesselOf(record) {
  return {
    id: record.id,
    name: record.name,
    source: record.source,
    year: Number.isInteger(record.year) ? record.year : null,
    lat: Number.isFinite(record.lat) ? record.lat : null,
    lon: Number.isFinite(record.lon) ? record.lon : null,
    url: record.url ?? null,
  };
}

function claimId(record, suffix) {
  return `${record.id}:${suffix}`;
}

/**
 * Collapse origin ids, keep the copies visible, and never call one origin a
 * consensus.
 */
export function summarizeOrigins(claims) {
  const list = Array.isArray(claims) ? claims : [];
  const raw = new Set(list.flatMap((claim) => claim.origins ?? []));
  const groups = [...raw].map((id) => ({
    id,
    ...(ORIGIN_GROUPS[id] ?? ORIGIN_GROUPS['source-inconnue']),
  }));
  // Le compte ne retient que les groupes probants et indépendants. Une copie
  // d'une même origine est repliée ; une fixture ne compte jamais comme origine.
  const probative = groups.filter((group) => group.independent);
  const collapsed = new Set(probative.map((group) => group.copyOf ?? group.id));
  const count = collapsed.size;
  const independent = count >= 2;
  const consensus = independent;
  const labels = [...new Set(probative.map((group) => group.label))];
  const nonIndependent = groups.filter((group) => !group.independent);
  const copy = groups.some((group) => group.copyOf) ? ' (copie comprise)' : '';
  const notProven = nonIndependent.length
    ? ` · ne compte pas comme origine : ${nonIndependent
        .map((group) => group.label)
        .join(', ')}`
    : '';

  let label;
  if (count === 0) {
    label = `0 origine probante — aucune source ne soutient cette réponse${notProven}`;
  } else if (count === 1) {
    label = `1 origine — ${labels[0]}${copy} — ce n’est pas un consensus${notProven}`;
  } else {
    label = `${count} origines indépendantes : ${labels.join(' et ')}${copy}${notProven}`;
  }

  return {
    count,
    independent,
    consensus,
    label,
    groups: groups.map((group) => ({
      id: group.id,
      label: group.label,
      kind: group.kind,
      date: group.date,
      independent: group.independent,
      counts: Boolean(group.independent),
      copyOf: group.copyOf ?? null,
    })),
  };
}

/** Identity of the wreck, from the real record. */
function identityClaim(record, dataState) {
  return makeClaim({
    id: claimId(record, 'identite'),
    text: `« ${record.name} » figure dans les données d’épaves australiennes utilisées.`,
    valueLabel: 'Nom',
    value: record.name,
    identifier: { type: 'Identifiant source', value: record.id },
    source: sourceFor(record, dataState),
    state: 'terminee',
    origins: ['wikidata'],
  });
}

/** When the wreck sank, or the explicit unknown. */
function sinkingClaim(record, dataState) {
  const source = sourceFor(record, dataState);
  const date =
    record.date ?? (Number.isInteger(record.year) ? String(record.year) : null);
  if (date) {
    return makeClaim({
      id: claimId(record, 'naufrage'),
      text: record.date
        ? `Le naufrage est daté du ${record.date}.`
        : `L’année de naufrage est ${record.year}.`,
      valueLabel: 'Date de naufrage',
      value: date,
      identifier: { type: 'Identifiant source', value: record.id },
      source,
      state: 'terminee',
      origins: ['wikidata'],
    });
  }
  return makeClaim({
    id: claimId(record, 'naufrage'),
    text: 'La source ne donne pas de date de naufrage structurée.',
    valueLabel: 'Date de naufrage',
    value: null,
    identifier: { type: 'Identifiant source', value: record.id },
    source,
    state: 'a_qualifier',
    unknown: {
      reason: 'La fiche source ne contient ni date ni année de naufrage.',
      needs: [
        'Consulter une source datée (registre d’épaves australien, article).',
        'Ajouter la date au champ structuré, avec sa précision.',
      ],
    },
    origins: ['wikidata'],
  });
}

/** The coverage of the extract, with its date and its real count. */
function coverageClaim(records, dataState) {
  return makeClaim({
    id: 'extract:couverture',
    text: `L’extrait utilisé contient ${records.length} enregistrements réels d’épaves australiennes.`,
    valueLabel: 'Couverture de l’extrait',
    value: String(records.length),
    identifier: { type: 'Extrait', value: EXTRACT_ID },
    source: {
      name: 'Wikidata Query Service',
      law: 'CC0 1.0 — domaine public volontaire',
      versionDate: versionDateOf(dataState),
      license: 'CC0-1.0',
      url: 'https://query.wikidata.org/',
      access: 'public',
      redistribution: 'établi',
      learning: 'établi',
    },
    state: 'terminee',
    origins: ['wikidata'],
  });
}

function registerRights(register) {
  const source = register?.source ?? {};
  return {
    name: source.name ?? 'Registre de démonstration (fixture locale)',
    law: source.law ?? 'inconnu',
    versionDate: register?.versionDate ?? 'inconnu',
    license: source.license ?? 'inconnu',
    url: null,
    access: source.access ?? 'public',
    redistribution: source.redistribution ?? 'établi',
    learning: source.learning ?? 'a_qualifier',
  };
}

function companyFor(register, recordId) {
  const companies = Array.isArray(register?.companies) ? register.companies : [];
  return (
    companies.find(
      (company) =>
        Array.isArray(company?.linkedWreckIds) &&
        company.linkedWreckIds.includes(recordId),
    ) ?? null
  );
}

function linkedClaims(record, company, register) {
  const source = registerRights(register);
  return [
    makeClaim({
      id: claimId(record, 'societe'),
      text: `La fixture associe ce navire à « ${company.name} ».`,
      valueLabel: 'Société',
      value: company.name,
      identifier: company.acn ? { type: 'ACN', value: String(company.acn) } : null,
      source,
      state: 'a_qualifier',
      origins: ['fixture'],
    }),
    makeClaim({
      id: claimId(record, 'lien'),
      text: 'Le lien est posé par la fixture : aucune pièce réelle ne l’atteste.',
      valueLabel: 'Lien',
      value: company.linkBasis ?? 'Fixture de démonstration.',
      identifier: { type: 'Clé de fixture', value: company.key ?? 'inconnu' },
      source,
      state: 'a_qualifier',
      origins: ['fixture'],
    }),
  ];
}

/** The real ASIC register is published, and is not installed here. */
function asicDatasetClaim() {
  return makeClaim({
    id: 'asic:jeu',
    text:
      'Le registre ASIC est publié chaque mardi sous CC BY 3.0 AU ; ce jeu de données n’est pas installé dans cette instance.',
    valueLabel: 'Registre ASIC publié',
    value: '4 468 610 lignes, CSV 401 762 684 o, 15 colonnes',
    identifier: { type: 'Références', value: 'AU-S22, AU-S23, AU-S24' },
    source: {
      name: 'ASIC — jeu « ASIC Companies » (chaîne AU)',
      law: 'Corporations Act 2001 (Cth), Div 2, s 1274',
      versionDate: '2026-12-09',
      license: 'CC BY 3.0 AU — attribution',
      url: 'https://data.gov.au/data/dataset/asic-companies',
      access: 'public',
      redistribution: 'établi',
      learning: 'a_qualifier',
    },
    state: 'terminee',
    origins: ['asic-dossier'],
  });
}

function registerUnknown() {
  return {
    question: 'Ce navire est-il lié à une société australienne enregistrée ?',
    reason: 'Aucun registre australien réel n’est installé dans cette instance.',
    needs: [
      'Télécharger le jeu ASIC Companies (data.gov.au, CSV 401 762 684 o) sous CC BY 3.0 AU.',
      'L’indexer dans services/hub (HUB_DATA_DIR) avec ses 15 colonnes.',
      'Rapprocher le navire de la société par ACN, puis joindre la pièce qui nomme le navire.',
    ],
  };
}

/** A dated comparison of two versions of the same origin. */
function historyFor(record, records) {
  const [before, after] = VERSIONS;
  if (!before || !after) return null;
  const same = [];
  const changed = [];
  if (record) {
    same.push({ field: 'Nom', value: record.name });
    same.push({ field: 'Identifiant', value: record.id });
    if (Number.isFinite(record.lat) && Number.isFinite(record.lon)) {
      same.push({ field: 'Position', value: `${record.lat}, ${record.lon}` });
    }
    same.push({
      field: 'Date de naufrage',
      value: record.date ?? (Number.isInteger(record.year) ? String(record.year) : 'inconnu dans les deux versions'),
    });
  }
  changed.push({
    field: 'Couverture',
    before: `${countFr(records.length)} enregistrements`,
    after: `${countFr(after.records)} enregistrements`,
    beforeDate: before.date,
    afterDate: after.date,
    beforeSource: `${before.label} (${before.route})`,
    afterSource: `${after.label} (${after.route})`,
    why:
      'La route en direct sert plus d’enregistrements que l’extrait hors ligne. Même origine Wikidata : ce n’est pas une confirmation indépendante, et ce n’est pas une correction.',
  });
  return {
    versions: VERSIONS.map((version) => ({ ...version })),
    same,
    changed,
    note:
      'Deux versions datées de la même origine ; ce n’est pas une correction. Aucune valeur n’est inventée : un champ absent reste « inconnu ».',
  };
}

/** Corrections that touch this answer, from the dated ledger. */
function correctionsFor(claims, rawQuestion) {
  const q = normalizeText(rawQuestion);
  const hasAsic = claims.some((claim) => claim.origins?.includes('asic-dossier'));
  const hasFixture = claims.some((claim) => claim.origins?.includes('fixture'));
  const asksLink = /societe|lien|possede|proprietaire/.test(q);
  const asksAsic = /asic|registre/.test(q);
  return CORRECTIONS.filter(
    (entry) =>
      (entry.taskId === 'registre-asic-reel' && (hasAsic || asksAsic)) ||
      (entry.taskId === 'lien-societe-reelle' && (hasFixture || asksLink)),
  );
}

/** A claim that carries one correction: old value dated, new value dated. */
function correctionClaim(entry) {
  return makeClaim({
    id: `correction:${entry.id}`,
    text:
      `Correction ${entry.id} du ${entry.date} : « ${entry.old.value} » ` +
      `(${entry.old.date}) devient « ${entry.new.value} » (${entry.new.date}).`,
    valueLabel: 'Correction datée',
    value: `${entry.old.value} → ${entry.new.value}`,
    identifier: { type: 'Tâche', value: entry.taskId },
    source: {
      name: entry.origin,
      law: 'Rapport de vérification interne',
      versionDate: entry.date,
      license: 'interne',
      url: null,
      access: 'public',
      redistribution: 'établi',
      learning: 'a_qualifier',
    },
    state: 'terminee',
    origins: [entry.originId ?? 'rapport-verification'],
  });
}

/**
 * Answer one bounded nautical question.
 *
 * @param {string} question
 * @param {{
 *   records?: object[],
 *   register?: object|null,
 *   now?: () => Date,
 *   dataState?: {mode?: string, label?: string, fetchedAt?: string|null},
 * }} options
 * @returns {object}
 */
export function answerNauticalQuestion(question, options = {}) {
  const rawQuestion = typeof question === 'string' ? question.trim() : '';
  const records = Array.isArray(options.records) ? options.records.filter(Boolean) : [];
  const register =
    options.register && typeof options.register === 'object' ? options.register : null;
  const dataState = {
    mode: options.dataState?.mode === 'live' ? 'live' : 'extract',
    label:
      // i18n-ignore: page française autonome du parcours W01
      options.dataState?.label ??
      `Extrait local des épaves australiennes (${records.length} enregistrements)`,
    fetchedAt: parseIso(options.dataState?.fetchedAt),
  };
  const answerDate = parseIso(options.now?.() ?? new Date());
  const dataDate = dataState.fetchedAt;
  const perimeter = {
    handles: [...DOMAIN.handles],
    rejects: [...DOMAIN.rejects],
  };
  const base = {
    question: rawQuestion,
    vessel: null,
    claims: [],
    unknowns: [],
    perimeter,
    fixture: { used: false, label: register?.label ?? '' },
    dataState,
    refusal: null,
  };

  /** Attach the W02 fields to every answer, without rewriting its content. */
  const finish = (result) => {
    const claims = Array.isArray(result.claims) ? result.claims : [];
    const futureProof = Boolean(dataDate && answerDate && dataDate > answerDate);
    const unknowns = [...(result.unknowns ?? [])];
    if (futureProof) {
      unknowns.push({
        question: 'La donnée est-elle antérieure à la réponse ?',
        reason: `La donnée est datée du ${formatDateFr(dataDate)}, après la réponse du ${formatDateFr(answerDate)} : elle n’est pas présentée comme connue à cette date.`,
        needs: ['Utiliser une copie datée avant la réponse.'],
      });
    }
    // The origin count speaks for the decisive conclusion, not for the
    // supporting metadata cards (the ASIC volume, the extract coverage).
    const decisive = claims.filter(
      (claim) => claim.id !== 'asic:jeu' && claim.id !== 'extract:couverture',
    );
    return {
      ...base,
      answerDate,
      dataDate,
      futureProof,
      origins: summarizeOrigins(decisive.length ? decisive : claims),
      history: result.history ?? null,
      corrections: result.corrections ?? [],
      ...result,
      claims,
      unknowns,
    };
  };

  if (!rawQuestion) {
    return finish({
      verdict: 'hors-domaine',
      answer: 'Hors périmètre. Aucune question n’a été posée : rien n’est validé.',
      refusal: { reason: 'La question est vide.' },
    });
  }

  // W02: compare two dated versions of the same answer.
  if (asksHistory(rawQuestion)) {
    const record = findRecord(rawQuestion, records);
    const history = historyFor(record, records);
    const changed = history?.changed?.[0];
    return finish({
      verdict: 'constat',
      answer: limit(
        history
          ? `Deux versions datées de la même origine. ${formatDateFr(history.versions[0].date)} : ${countFr(history.versions[0].records)} enregistrements (${history.versions[0].route}). ${formatDateFr(history.versions[1].date)} : ${countFr(history.versions[1].records)} enregistrements (${history.versions[1].route}). ` +
              (record
                ? `Le nom, l’identifiant et la position de « ${record.name} » ne changent pas ; la couverture change. `
                : 'La couverture change. ') +
              'Même origine Wikidata : ce n’est pas une confirmation indépendante.'
          : 'Inconnu. Aucune version datée n’est disponible.',
      ),
      vessel: record ? vesselOf(record) : null,
      claims: [
        makeClaim({
          id: 'history:versions',
          text:
            'Deux versions datées de la même origine Wikidata : un extrait hors ligne et la copie de la route /api/shipwrecks.',
          valueLabel: 'Versions comparées',
          value: changed
            ? `${changed.before} → ${changed.after}`
            : 'inconnu',
          identifier: { type: 'Versions', value: history ? history.versions.map((v) => v.id).join(', ') : 'inconnu' },
          source: {
            name: 'Wikidata Query Service (deux copies datées)',
            law: 'CC0 1.0 — domaine public volontaire',
            versionDate: versionDateOf(dataState),
            license: 'CC0-1.0',
            url: 'https://query.wikidata.org/',
            access: 'public',
            redistribution: 'établi',
            learning: 'établi',
          },
          state: 'terminee',
          origins: ['wikidata', 'live-route'],
        }),
      ],
      history,
    });
  }

  // W02: a correction keeps the original assertion, dated, and adds the new one.
  if (asksCorrection(rawQuestion)) {
    const q = normalizeText(rawQuestion);
    const wanted = /asic|registre/.test(q)
      ? 'registre-asic-reel'
      : /societe|lien|possede|proprietaire/.test(q)
        ? 'lien-societe-reelle'
        : null;
    const entries = wanted
      ? CORRECTIONS.filter((entry) => entry.taskId === wanted)
      : CORRECTIONS;
    const claims = entries.map(correctionClaim);
    return finish({
      verdict: 'constat',
      answer: limit(
        entries.length
          ? entries
              .map(
                (entry) =>
                  `${entry.id} (${entry.date}) : « ${entry.old.value} » reste daté du ${entry.old.date} ; la correction datée du ${entry.new.date} dit « ${entry.new.value} ». Tâche touchée : ${entry.taskLabel}.`,
              )
              .join(' ')
          : 'Inconnu. Aucune correction ne correspond à cette question.',
      ),
      claims,
      corrections: entries,
    });
  }

  // W02: how many origins support the conclusion.
  if (asksOrigins(rawQuestion)) {
    const record = findRecord(rawQuestion, records);
    const claims = record
      ? [identityClaim(record, dataState)]
      : [];
    const summary = summarizeOrigins(claims);
    return finish({
      verdict: 'constat',
      answer: limit(
        record
          ? `${summary.label}. Origine : Wikidata, relevé du ${formatDateFr(dataDate)}. La position et la date de naufrage viennent de la même fiche : elles ne comptent pas comme une seconde origine.`
          : 'Inconnu. La question ne nomme aucun navire de l’extrait : aucune origine n’est comptée.',
      ),
      vessel: record ? vesselOf(record) : null,
      claims,
    });
  }

  // W02: a count of the extract, not of all Australian wrecks.
  if (asksWreckCount(rawQuestion)) {
    return finish({
      verdict: 'compte',
      answer: limit(
        `L’extrait contient ${records.length} enregistrements, relevé le ${formatDateFr(dataDate)}. ` +
          'Ce compte porte sur l’extrait, pas sur toutes les épaves d’Australie.',
      ),
      claims: [coverageClaim(records, dataState)],
    });
  }

  // W02: the date of the data, never merged with the date of the answer.
  if (asksExtractDate(rawQuestion)) {
    return finish({
      verdict: 'compte',
      answer: limit(
        dataDate
          ? `La donnée utilisée est l’extrait Wikidata relevé le ${formatDateFr(dataDate)}. La réponse est calculée le ${formatDateFr(answerDate)} : ce sont deux dates distinctes.`
          : 'Inconnu. La date de l’extrait n’est pas disponible.',
      ),
      claims: [coverageClaim(records, dataState)],
    });
  }

  // A company question is about the register, not about a wreck whose name it
  // happens to contain.
  if (asksCompany(rawQuestion)) {
    const claims = [asicDatasetClaim()];
    return finish({
      verdict: 'inconnu',
      answer: limit(
        'Inconnu. Aucun registre australien réel n’est installé : je ne peux ni confirmer ni exclure l’existence de cette société.',
      ),
      claims,
      corrections: correctionsFor(claims, rawQuestion),
      unknowns: [
        {
          ...registerUnknown(),
          question: 'Cette société australienne existe-t-elle ?',
          reason:
            'Aucun registre australien réel n’est installé : la fixture ne nomme aucune entité réelle.',
          needs: [
            'Installer le module chain/AU (opérateur ASIC).',
            'Charger les registres dans services/hub (HUB_DATA_DIR).',
            'Interroger ASIC par nom exact ou ACN, puis citer la fiche.',
          ],
        },
      ],
    });
  }

  // A count of registered companies is a register question. The ASIC dataset
  // documents the rows, but the exact count needs the installed dataset.
  if (asksRegisterCount(rawQuestion)) {
    const claims = [asicDatasetClaim()];
    return finish({
      verdict: 'inconnu',
      answer: limit(
        'Inconnu. Le registre ASIC publie 4 468 610 lignes sous CC BY 3.0 AU, mais ce jeu de données n’est pas installé : le nombre exact de sociétés enregistrées n’est pas calculé ici.',
      ),
      claims,
      corrections: correctionsFor(claims, rawQuestion),
      unknowns: [
        {
          ...registerUnknown(),
          question: 'Combien de sociétés sont enregistrées en Australie ?',
          reason:
            'Le jeu ASIC n’est pas installé : le nombre de lignes est publié, le nombre de sociétés actives ne l’est pas dans cette instance.',
        },
      ],
    });
  }

  const record = findRecord(rawQuestion, records);
  const anchor = hasAnchor(rawQuestion) || hasShipPrefix(rawQuestion);

  // Out of domain: an explicit foreign topic, and no vessel or nautical word.
  if (!record && !anchor) {
    const topic = OUT_TOPICS.find((candidate) => candidate.test(normalizeText(rawQuestion)));
    return finish({
      verdict: 'hors-domaine',
      answer: limit(
        topic
          ? `Hors périmètre. Sujet non traité (${topic.label}) : la question est refusée, pas validée.`
          : 'Hors périmètre. Cette question ne porte pas sur les navires australiens : elle est refusée, pas validée.',
      ),
      refusal: {
        reason: topic
          ? `La question relève de ${topic.label}, hors du domaine nautique.`
          : 'La question ne nomme ni navire australien ni registre australien.',
      },
    });
  }

  // In domain, but no record carries this name.
  if (!record) {
    const quoted = quotedName(rawQuestion);
    const named = quoted ?? namedVessel(rawQuestion);
    const claims = [asicDatasetClaim()];
    if (records.length) claims.push(coverageClaim(records, dataState));
    return finish({
      verdict: 'navire-inconnu',
      answer: limit(
        named
          ? `Je ne trouve pas « ${named} » dans l’extrait australien. Donnez son nom exact ou son identifiant source (par exemple wikidata:Q…).`
          : 'Je ne trouve pas ce navire dans l’extrait australien. Nommez-le exactement, ou donnez son identifiant source (par exemple wikidata:Q…).',
      ),
      claims,
      corrections: correctionsFor(claims, rawQuestion),
      unknowns: [
        {
          question: 'Ce navire figure-t-il dans l’extrait ?',
          reason: named
            ? `Aucun enregistrement ne correspond à « ${named} ».`
            : 'La question ne nomme aucun navire connu de l’extrait.',
          needs: [
            'Donner le nom exact du navire.',
            'Donner son identifiant source (par exemple wikidata:Q…).',
          ],
        },
        registerUnknown(),
      ],
    });
  }

  // A known wreck. Its identity and its date are real.
  const claims = [
    identityClaim(record, dataState),
    sinkingClaim(record, dataState),
    asicDatasetClaim(),
  ];
  const company = companyFor(register, record.id);
  const vessel = vesselOf(record);

  // The question asks who owns the ship now. The fixture link is not an
  // answer: keep present ownership unknown instead of showing it.
  if (asksCurrentOwner(rawQuestion)) {
    claims.push(
      makeClaim({
        id: claimId(record, 'lien'),
        text: 'Le propriétaire actuel n’est pas établi par les sources installées.',
        valueLabel: 'Propriétaire actuel',
        value: null,
        identifier: null,
        source: registerRights(register),
        state: 'a_qualifier',
        unknown: {
          reason:
            'Aucun registre ASIC réel n’est installé : la fixture ne prouve pas le propriétaire actuel.',
          needs: registerUnknown().needs,
        },
        origins: ['fixture'],
      }),
    );
    return finish({
      verdict: 'inconnu',
      answer: limit(
        `Inconnu. Le propriétaire actuel de « ${record.name} » n’est pas établi : aucun registre ASIC réel n’est installé, et la fixture ne prouve aucun lien réel.`,
      ),
      vessel,
      claims,
      corrections: correctionsFor(claims, rawQuestion),
      unknowns: [registerUnknown()],
    });
  }

  // The question asks for a ship fact this journey does not handle. Refuse it
  // instead of answering a different question.
  if (asksOtherFact(rawQuestion)) {
    return finish({
      verdict: 'hors-domaine',
      answer: limit(
        'Hors périmètre du parcours. Cette question porte sur l’histoire ou la vie du navire, que ce parcours ne traite pas : aucune réponse n’est validée.',
      ),
      vessel,
      refusal: {
        reason:
          'Le parcours traite le lien avec une société australienne et la position enregistrée. Il ne traite ni la construction, ni la découverte, ni la cargaison, ni l’équipage.',
      },
    });
  }

  // The question asks where the wreck lies. Answer that, from the record, and
  // keep the register link explicitly unknown instead of answering another
  // question.
  if (asksLocation(rawQuestion)) {
    claims.push(
      makeClaim({
        id: claimId(record, 'position'),
        text: `La position enregistrée est ${record.lat}, ${record.lon} (latitude, longitude).`,
        valueLabel: 'Position',
        value: `${record.lat}, ${record.lon}`,
        identifier: { type: 'Identifiant source', value: record.id },
        source: sourceFor(record, dataState),
        state: 'terminee',
        origins: ['wikidata'],
      }),
    );
    claims.push(
      makeClaim({
        id: claimId(record, 'lien'),
        text: 'Le lien avec une société australienne reste inconnu.',
        valueLabel: 'Lien',
        value: null,
        identifier: null,
        source: registerRights(register),
        state: 'a_qualifier',
        unknown: {
          reason: 'Aucun registre australien réel n’est installé.',
          needs: registerUnknown().needs,
        },
        origins: ['fixture'],
      }),
    );
    return finish({
      verdict: 'inconnu',
      answer: limit(
        `Position connue : ${record.lat}, ${record.lon} (latitude, longitude). Le lien avec une société australienne reste inconnu.`,
      ),
      vessel,
      claims,
      corrections: correctionsFor(claims, rawQuestion),
      unknowns: [registerUnknown()],
    });
  }

  if (company) {
    claims.push(...linkedClaims(record, company, register));
    return finish({
      verdict: 'lie',
      answer: limit(
        `Oui, avec réserve : « ${record.name} » est relié à « ${company.name} » par une fixture, pas par une pièce réelle. Aucune donnée ASIC réelle n’est installée.`,
      ),
      vessel,
      claims,
      // i18n-ignore: page française autonome du parcours W01
      fixture: { used: true, label: register?.label ?? 'Fixture de démonstration' },
      corrections: correctionsFor(claims, rawQuestion),
      unknowns: [
        {
          question: 'Le lien est-il prouvé par une pièce réelle ?',
          reason: 'La seule source du lien est une fixture de démonstration.',
          needs: [
            'Installer chain/au et charger les registres réels dans services/hub.',
            'Retrouver la société par son ACN et joindre la pièce qui nomme le navire.',
          ],
        },
      ],
    });
  }

  return finish({
    verdict: 'inconnu',
    answer: limit(
      `Inconnu. « ${record.name} » est attesté comme épave, mais aucun registre australien n’est installé : le lien n’est ni établi ni exclu.`,
    ),
    vessel,
    claims,
    corrections: correctionsFor(claims, rawQuestion),
    unknowns: [registerUnknown()],
  });
}

/** The states module is re-exported so callers read the same vocabulary. */
export { STATES };
