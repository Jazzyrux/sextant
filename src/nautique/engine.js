/**
 * The nautical reasoning of the W01 journey: one bounded question in, one
 * short answer with one evidence card per decisive claim, plus the explicit
 * unknowns and the perimeter.
 *
 * This module is pure: no network, no DOM, no file read. The caller supplies
 * the wreck records, the register and the state of the data. The same call
 * gives the same answer for the same inputs.
 *
 * The honesty rules of the wave live here:
 * - `lie` needs a register entry for this wreck. The only register entry in
 *   this instance is a fixture, so a linked answer always says "fixture".
 *   `chain/AU/` documents the real ASIC dataset, but no dataset is installed.
 * - Without a real register the link is `inconnu`, never `non-lie`: not
 *   established is not the same as excluded.
 * - A source whose redistribution right is not established shows its
 *   provenance, never its raw value.
 */
import { DOMAIN, STATES } from './states.js';

const EXTRACT_ID = 'data/nautique/australia-wrecks.json';
const ANSWER_MAX = 300;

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
  return ANCHORS.some((anchor) => q === anchor || q.includes(` ${anchor} `) || q.startsWith(`${anchor} `) || q.endsWith(` ${anchor}`));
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
  return owner && (/\baujourd|\bactuel|\bactuelle|\bmaintenant|\bnow\b/.test(q) || q.includes('societe'));
}

/** A count of registered Australian companies, which the ASIC game holds. */
function asksRegisterCount(rawQuestion) {
  const q = normalizeText(rawQuestion);
  return (
    /\bsocietes?\b/.test(q) &&
    /australi/.test(q) &&
    /\b(combien|nombre)\b/.test(q)
  );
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

function versionDateOf(dataState) {
  const raw = dataState?.fetchedAt;
  if (!raw) return 'inconnu';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return 'inconnu';
  return date.toISOString().slice(0, 10);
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
  });
}

/** When the wreck sank, or the explicit unknown. */
function sinkingClaim(record, dataState) {
  const source = sourceFor(record, dataState);
  const date = record.date ?? (Number.isInteger(record.year) ? String(record.year) : null);
  if (date) {
    return makeClaim({
      id: claimId(record, 'naufrage'),
      text:
        record.date
          ? `Le naufrage est daté du ${record.date}.`
          : `L’année de naufrage est ${record.year}.`,
      valueLabel: 'Date de naufrage',
      value: date,
      identifier: { type: 'Identifiant source', value: record.id },
      source,
      state: 'terminee',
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

function linkedClaims(record, company, register, dataState) {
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
    }),
    makeClaim({
      id: claimId(record, 'lien'),
      text:
        'Le lien est posé par la fixture : aucune pièce réelle ne l’atteste.',
      valueLabel: 'Lien',
      value: company.linkBasis ?? 'Fixture de démonstration.',
      identifier: { type: 'Clé de fixture', value: company.key ?? 'inconnu' },
      source,
      state: 'a_qualifier',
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
  const register = options.register && typeof options.register === 'object' ? options.register : null;
  const dataState = {
    mode: options.dataState?.mode === 'live' ? 'live' : 'extract',
    label:
      // i18n-ignore: page française autonome du parcours W01
      options.dataState?.label ??
      `Extrait local des épaves australiennes (${records.length} enregistrements)`,
    fetchedAt: options.dataState?.fetchedAt ?? null,
  };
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

  if (!rawQuestion) {
    return {
      ...base,
      verdict: 'hors-domaine',
      answer: 'Hors périmètre. Aucune question n’a été posée : rien n’est validé.',
      refusal: { reason: 'La question est vide.' },
    };
  }

  // A company question is about the register, not about a wreck whose name it
  // happens to contain.
  if (asksCompany(rawQuestion)) {
    return {
      ...base,
      verdict: 'inconnu',
      answer: limit(
        'Inconnu. Aucun registre australien réel n’est installé : je ne peux ni confirmer ni exclure l’existence de cette société.',
      ),
      claims: [asicDatasetClaim()],
      unknowns: [
        {
          ...registerUnknown(),
          question: 'Cette société australienne existe-t-elle ?',
          reason:
            'Aucun registre australien réel n’est installé : la fixture ne nomme aucune entité réelle.',
          needs: [
            'Installer le module chain/au (opérateur ASIC).',
            'Charger les registres dans services/hub (HUB_DATA_DIR).',
            'Interroger ASIC par nom exact ou ACN, puis citer la fiche.',
          ],
        },
      ],
    };
  }

  // A count of registered companies is a register question. The ASIC dataset
  // documents the rows, but the exact count needs the installed dataset.
  if (asksRegisterCount(rawQuestion)) {
    return {
      ...base,
      verdict: 'inconnu',
      answer: limit(
        'Inconnu. Le registre ASIC publie 4 468 610 lignes sous CC BY 3.0 AU, mais ce jeu de données n’est pas installé : le nombre exact de sociétés enregistrées n’est pas calculé ici.',
      ),
      claims: [asicDatasetClaim()],
      unknowns: [
        {
          ...registerUnknown(),
          question: 'Combien de sociétés sont enregistrées en Australie ?',
          reason:
            'Le jeu ASIC n’est pas installé : le nombre de lignes est publié, le nombre de sociétés actives ne l’est pas dans cette instance.',
        },
      ],
    };
  }

  const record = findRecord(rawQuestion, records);
  const anchor = hasAnchor(rawQuestion) || hasShipPrefix(rawQuestion);

  // Out of domain: an explicit foreign topic, and no vessel or nautical word.
  if (!record && !anchor) {
    const topic = OUT_TOPICS.find((candidate) => candidate.test(normalizeText(rawQuestion)));
    return {
      ...base,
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
    };
  }

  // In domain, but no record carries this name.
  if (!record) {
    const quoted = quotedName(rawQuestion);
    const named = quoted ?? namedVessel(rawQuestion);
    const claims = [];
    claims.push(asicDatasetClaim());
    if (records.length) {
      claims.push(
        makeClaim({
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
        }),
      );
    }
    return {
      ...base,
      verdict: 'navire-inconnu',
      answer: limit(
        named
          ? `Je ne trouve pas « ${named} » dans l’extrait australien. Donnez son nom exact ou son identifiant source (par exemple wikidata:Q…).`
          : 'Je ne trouve pas ce navire dans l’extrait australien. Nommez-le exactement, ou donnez son identifiant source (par exemple wikidata:Q…).',
      ),
      claims,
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
    };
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
      }),
    );
    return {
      ...base,
      verdict: 'inconnu',
      answer: limit(
        `Inconnu. Le propriétaire actuel de « ${record.name} » n’est pas établi : aucun registre ASIC réel n’est installé, et la fixture ne prouve aucun lien réel.`,
      ),
      vessel,
      claims,
      unknowns: [registerUnknown()],
    };
  }

  // The question asks for a ship fact this journey does not handle. Refuse it
  // instead of answering a different question.
  if (asksOtherFact(rawQuestion)) {
    return {
      ...base,
      verdict: 'hors-domaine',
      answer: limit(
        'Hors périmètre du parcours. Cette question porte sur l’histoire ou la vie du navire, que ce parcours ne traite pas : aucune réponse n’est validée.',
      ),
      vessel,
      refusal: {
        reason:
          'Le parcours traite le lien avec une société australienne et la position enregistrée. Il ne traite ni la construction, ni la découverte, ni la cargaison, ni l’équipage.',
      },
    };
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
      }),
    );
    return {
      ...base,
      verdict: 'inconnu',
      answer: limit(
        `Position connue : ${record.lat}, ${record.lon} (latitude, longitude). Le lien avec une société australienne reste inconnu.`,
      ),
      vessel,
      claims,
      unknowns: [registerUnknown()],
    };
  }

  if (company) {
    claims.push(...linkedClaims(record, company, register, dataState));
    return {
      ...base,
      verdict: 'lie',
      answer: limit(
        `Oui, avec réserve : « ${record.name} » est relié à « ${company.name} » par une fixture, pas par une pièce réelle. Aucune donnée ASIC réelle n’est installée.`,
      ),
      vessel,
      claims,
      // i18n-ignore: page française autonome du parcours W01
      fixture: { used: true, label: register?.label ?? 'Fixture de démonstration' },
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
    };
  }

  return {
    ...base,
    verdict: 'inconnu',
    answer: limit(
      `Inconnu. « ${record.name} » est attesté comme épave, mais aucun registre australien n’est installé : le lien n’est ni établi ni exclu.`,
    ),
    vessel,
    claims,
    unknowns: [registerUnknown()],
  };
}

/** The states module is re-exported so callers read the same vocabulary. */
export { STATES };
