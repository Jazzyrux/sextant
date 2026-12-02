import { searchRegistry } from './registries.js';
import {
  SECTORS,
  SECTOR_VOCABULARY,
  buyersOf,
  cityInText,
  cityNear,
  haversineKm,
  inferCountry,
  inferSector,
  sectorOf,
} from './sectors.js';
import { duplicateGroups } from './dedupe.js';
import {
  ACCOUNT_REQUIRED,
  AUDIT_DATE,
  KEYLESS_SOURCES,
  keylessCoverage,
} from './keylessSources.js';
import {
  BULK_BLOCKED,
  BULK_DIRECTORIES,
  bulkCoverage,
} from './bulkDirectories.js';
import {
  ACCESS_LABELS,
  WORLD_REGISTERS,
  collectionPlan,
  countryNamedInText,
  registerCoverage,
  registerFor,
  registerNamedInText,
  unlockPath,
} from './worldRegisters.js';

/**
 * The commercial chat's engine.
 *
 * It answers from the stored book, never from a language model's memory, so a
 * number in an answer can always be traced to rows the agents wrote. Two
 * question shapes matter and both are first-class:
 *  - "je cherche les chocolatiers de ma ville" — a sector and a place, answered
 *    with mapped companies, a count and a camera position;
 *  - "je suis une entreprise qui vend Y, qui sont mes cibles ?" — a company
 *    profile, matched against the buyer graph in `sectors.js`, ranked by
 *    sector fit, distance and how complete the record is.
 *
 * Text in, structured answer out: the Vue bar renders `answer`, the company
 * cards and the `view`; nothing in the reply depends on a browser.
 */

const numberFormat = new Intl.NumberFormat('fr-FR');
// The register directory stores canonical English country names; the chat speaks
// French, so the readable name comes from Intl rather than from a second table.
const regionNames = new Intl.DisplayNames(['fr'], { type: 'region' });
function countryLabel(code, fallback = null) {
  try {
    return regionNames.of(code) || fallback || code;
  } catch {
    return fallback || code;
  }
}

export function formatMoney(value, currency = 'EUR') {
  if (!Number.isFinite(value) || value <= 0) return null;
  const symbol = currency === 'GBP' ? '£' : currency === 'USD' ? '$' : '€';
  if (value >= 1_000_000_000)
    return `${(value / 1_000_000_000).toFixed(1).replace('.', ',')} Md${symbol}`;
  if (value >= 1_000_000)
    return `${(value / 1_000_000).toFixed(1).replace('.', ',')} M${symbol}`;
  if (value >= 1000) return `${Math.round(value / 1000)} k${symbol}`;
  return `${Math.round(value)} ${symbol}`;
}

function formatCount(value) {
  return numberFormat.format(Math.round(value || 0));
}

function bboxAround(lat, lon, radiusKm) {
  const latDelta = radiusKm / 111;
  const lonDelta =
    radiusKm / Math.max(20, 111 * Math.cos((lat * Math.PI) / 180));
  return {
    south: lat - latDelta,
    north: lat + latDelta,
    west: lon - lonDelta,
    east: lon + lonDelta,
  };
}

function placeFromAt(at) {
  if (!at || !Number.isFinite(at.lat) || !Number.isFinite(at.lon)) return null;
  const near = cityNear(at.lat, at.lon, 150);
  return {
    label: near ? near.name : `${at.lat.toFixed(2)}, ${at.lon.toFixed(2)}`,
    city: near?.name || null,
    country: near?.country || null,
    lat: near?.lat ?? at.lat,
    lon: near?.lon ?? at.lon,
    radiusKm: near?.radiusKm ?? 15,
  };
}

/** Place named in the text, else "here" from the map view, else null. */
export function resolvePlace(message, at) {
  const text = String(message || '');
  const named = cityInText(text);
  if (named)
    return {
      label: named.name,
      city: named.name,
      country: named.country,
      lat: named.lat,
      lon: named.lon,
      radiusKm: named.radiusKm,
      inferred: true,
    };
  if (
    /\b(ma ville|mon quartier|ici|autour de moi|près de moi|near me|my city|here)\b/i.test(
      text,
    )
  )
    return placeFromAt(at);
  return at ? placeFromAt(at) : null;
}

const HELP = [
  'Deux façons de m’interroger, en français ou en anglais :',
  '• « je cherche les chocolatiers de ma ville » — je croise le secteur et le lieu, je réponds avec les entreprises déjà collectées et je recadre la carte.',
  '• « je suis une entreprise qui vend du chocolat, qui sont mes cibles ? » — je construis votre profil, je croise le graphe acheteur, et je classe les segments par fit, distance et qualité de fiche.',
  'Vous pouvez aussi demander un état des lieux : « combien d’entreprises par secteur à Lyon ? ».',
  '• « quels registres couvrent le Kenya ? » — je réponds depuis l’annuaire mondial des registres : accès, opérateur, ce qu’il publie, et ce qu’il faut pour le débloquer.',
  '• « lance la meute » — l’agent 2 passe en couloirs parallèles : identité, contact, dirigeants, empreinte.',
].join('\n');

/**
 * Turn a message into intent, sector, place and company hints. Pure, so the
 * parser's behaviour is pinned by tests rather than by a live model.
 * @param {string} message
 * @param {{lat: number, lon: number}|null} at
 */
export function parseBusinessQuestion(message, at = null) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  const place = resolvePlace(text, at);
  const { sector, subsector } = inferSector(text, 'other');
  const country = inferCountry(text, place?.country || null);
  // The intelligence layer's questions are checked first: "part de marché"
  // would otherwise be read as a plain metrics request.
  const duplicateIntent = /\b(doublons?|d[ée]doublonn\w*|duplicates?)\b/i.test(
    lower,
  )
    ? 'duplicates'
    : null;
  const bulkIntent =
    /\b(t[ée]l[ée]charg\w*|annuaires?|bulk|dump|fichiers? (?:complets?|mensuels?|de registre)|archives? de registre)\b/i.test(
      lower,
    )
      ? 'bulk'
      : null;
  const keylessIntent =
    /\b(sans (?:créer |ouvrir |avoir )?(?:de )?compte|sans cl[ée]|keyless|sources? ouvertes?|open ?data|api ouvertes?|pas de compte)\b/i.test(
      lower,
    )
      ? 'keyless'
      : null;
  const registersIntent =
    /\b(meute|swarm|arm[ée]e d.agents|enrichissement massif)\b/i.test(lower)
      ? 'swarm'
      : /\b(registres?|sirene|siren|companies house|handelsregister|zefix|borme|krs|cnpj|edgar|abr|nzbn|kvk|cipc|cac|mca|acra)\b|\bsources? officielles?\b|\boù manque|\bcouverture (mondiale|des registres)\b/i.test(
            lower,
          )
        ? 'registers'
        : null;
  const intelIntent = /\b(graphify|graphe|contexte|fiche 360)\b/i.test(lower)
    ? 'graph'
    : /\b(similaires?|comparables?|qui me ressemble|ressemblent)\b/i.test(lower)
      ? 'similar'
      : /\b(tourn[ée]e|itin[ée]raire|route du jour|planifier (mes|une) (visites|route))\b/i.test(
            lower,
          )
        ? 'tour'
        : /\b(sectoris\w*|maill\w*|densit[ée]|d[ée]sert|trou de couverture|blancs? de couverture)\b/i.test(
              lower,
            )
          ? 'territory'
          : /\b(pib|population|th[ée]orique|par habitant|part de march[ée])\b/i.test(
                lower,
              )
            ? 'reference'
            : null;
  const intent =
    intelIntent ||
    bulkIntent ||
    keylessIntent ||
    duplicateIntent ||
    registersIntent ||
    (/\b(mes cibles|ma cible|mes clients|prospects?|clients potentiels|qui (peut|peuvent) m.acheter|qui sont mes|je cible|je vise|targets?)\b/i.test(
      lower,
    )
      ? 'targets'
      : /\b(chiffre d.affaires|combien|effectif|employés|salariés|statistiques?|analyse|potentiel de marché|taille du marché|panorama)\b/i.test(
            lower,
          )
        ? 'metrics'
        : /\b(aide|help|comment ça marche|que peux-tu)\b/i.test(lower)
          ? 'help'
          : 'find');
  // "je suis une entreprise qui produit/vend X" — the product phrase after the
  // verb carries the profile when the sector dictionary did not.
  const profileMatch =
    /\b(?:je suis|nous sommes|my company|i am|nous vendons|je vends|nous produisons|je produis)\b([\s\S]{0,160})/i.exec(
      text,
    );
  const profileText = profileMatch ? profileMatch[1].trim() : null;
  return {
    text,
    intent,
    sector,
    subsector,
    country,
    place,
    profileText,
  };
}

/** Score one company as a target for a profile. 0–100, explainable. */
export function scoreTarget(company, profile, origin) {
  let score = 0;
  const reasons = [];
  const fit = (profile.segments || []).find(
    (segment) => segment.sector === company.sector,
  );
  if (fit) {
    score += Math.round(fit.weight * 55);
    reasons.push(fit.why);
  } else if (company.sector === profile.sector) {
    score += 10;
    reasons.push('même secteur : partenariat ou sous-traitance possible');
  }
  if (origin && Number.isFinite(company.lat) && Number.isFinite(company.lon)) {
    const distance = haversineKm(
      origin.lat,
      origin.lon,
      company.lat,
      company.lon,
    );
    const proximity = Math.max(0, 25 - distance / 20);
    score += Math.round(proximity);
    if (distance <= 50) reasons.push(`à ${Math.round(distance)} km`);
    company.distanceKm = Math.round(distance);
  }
  score += Math.round((company.completeness || 0) / 12);
  if (company.phone || company.email) {
    score += 6;
    reasons.push('contact public disponible');
  }
  return { ...company, score: Math.min(100, score), reasons };
}

function profileFromQuestion(parsed, store) {
  const wanted = inferSector(
    `${parsed.text} ${parsed.profileText || ''}`,
    parsed.sector,
  );
  const sector = wanted.sector === 'other' ? parsed.sector : wanted.sector;
  const subsector = wanted.subsector || parsed.subsector || null;
  const terms = SECTOR_VOCABULARY[sector]?.terms || [];
  // The named company, if the book holds it: its own row is the best profile.
  const lower = parsed.text.toLowerCase();
  const named = store
    .search({ limit: 5000 })
    .filter((row) => row.name && row.name.length >= 6)
    .find((row) => lower.includes(row.name.toLowerCase()));
  const segments = buyersOf(sector, subsector);
  return {
    sector,
    subsector,
    label: sectorOf(sector).label,
    terms,
    segments,
    company: named || null,
    origin:
      named && named.lat != null
        ? { lat: named.lat, lon: named.lon }
        : parsed.place,
  };
}

function companyCard(company) {
  return {
    id: company.id,
    name: company.name,
    sector: company.sector,
    sectorLabel: sectorOf(company.sector).label,
    city: company.city,
    country: company.country,
    address: company.address,
    lat: company.lat,
    lon: company.lon,
    phone: company.phone,
    email: company.email,
    website: company.website,
    linkedin: company.linkedin,
    instagram: company.instagram,
    facebook: company.facebook,
    employees: company.employees,
    employeesBand: company.employeesBand,
    industry: company.industry,
    naf: company.naf,
    legalForm: company.legalForm,
    legalCapital: company.legalCapital,
    legalCapitalCurrency: company.legalCapitalCurrency,
    siren: company.siren,
    siret: company.siret,
    founded: company.founded,
    director: company.director,
    people: Array.isArray(company.people) ? company.people.slice(0, 6) : [],
    twitter: company.twitter,
    tiktok: company.tiktok,
    youtube: company.youtube,
    mapsUrl: company.mapsUrl,
    tripadvisor: company.tripadvisor,
    dossierScore: company.dossier?.score ?? null,
    revenue: company.revenue,
    revenueLabel: formatMoney(company.revenue, company.revenueCurrency),
    revenueBasis: company.revenueBasis,
    completeness: company.completeness,
    confidence: company.confidence,
    demo: Boolean(company.demo),
    distanceKm: company.distanceKm ?? null,
    score: company.score ?? null,
    reasons: company.reasons || [],
  };
}

/**
 * Answer one message.
 * @param {{message: string, at?: {lat: number, lon: number}, store: object, agents?: object}} input
 */
export async function answerBusinessQuestion({
  message,
  at = null,
  store,
  agents = null,
  intel = null,
  swarm = null,
}) {
  const parsed = parseBusinessQuestion(message, at);
  if (parsed.intent === 'help' || !parsed.text)
    return {
      intent: 'help',
      answer: HELP,
      companies: [],
      view: null,
      stats: null,
      suggestions: [
        'je cherche les chocolatiers de ma ville',
        'je suis une entreprise qui vend du chocolat, qui sont mes cibles ?',
        'combien d’entreprises par secteur à Lyon ?',
      ],
    };

  if (parsed.intent === 'bulk') return answerBulk();
  if (parsed.intent === 'keyless') return answerKeyless();
  if (parsed.intent === 'duplicates') return answerDuplicates(store);
  if (parsed.intent === 'registers') return answerRegisters(parsed, store);
  if (parsed.intent === 'swarm') return answerSwarm(store, swarm);
  if (parsed.intent === 'targets') return answerTargets(parsed, store);
  if (parsed.intent === 'metrics') return answerMetrics(parsed, store);
  if (
    ['graph', 'similar', 'tour', 'territory', 'reference'].includes(
      parsed.intent,
    )
  ) {
    if (!intel)
      return {
        intent: parsed.intent,
        answer:
          'La couche intelligence n’est pas branchée sur ce serveur : les études, sectorisations et tournées sont indisponibles.',
        companies: [],
        view: null,
        stats: null,
        suggestions: ['où en sont les agents ?'],
      };
    return answerIntel(parsed, store, intel);
  }
  return answerFind(parsed, store, agents);
}

/** The company the message is about, when one can be recognised in the book. */
export function companyInText(text, store) {
  const source = String(text || '');
  const lower = source.toLowerCase();
  // A full sentence is a poor search key ("graphify" would filter everything
  // out), so each substantial word is tried and the results are merged before
  // keeping only the names that really appear in the sentence.
  const words = source
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((word) => word.length > 3)
    .slice(0, 6);
  const candidates = new Map();
  for (const word of words)
    for (const row of store.search({ q: word, limit: 20 }))
      candidates.set(row.id, row);
  const named = [...candidates.values()]
    .filter((row) => row.name && lower.includes(row.name.toLowerCase()))
    .sort((left, right) => right.name.length - left.name.length)[0];
  return named || [...candidates.values()][0] || null;
}

/**
 * The sector a sentence really names, if exactly one.
 *
 * The general `inferSector` scores any substring, which is right when a whole
 * question is about chocolatiers but wrong for an aggregate tool: "sectorise le
 * marché" would pick up a passing word and cut the territory down to a sector
 * nobody asked about. Whole-word matching keeps these answers honest — no
 * confident sector, no sector filter.
 */
export function namedSectorInText(text) {
  const normalize = (value) =>
    ` ${String(value || '')
      .toLowerCase()
      .replace(/[^a-zà-ÿ0-9]+/g, ' ')
      .trim()} `;
  const haystack = normalize(text);
  const hits = [];
  for (const [sectorId, vocabulary] of Object.entries(SECTOR_VOCABULARY)) {
    const terms = [
      ...vocabulary.terms,
      ...Object.values(vocabulary.subsectors).flat(),
    ];
    const matches = (term) =>
      haystack.includes(normalize(term)) ||
      haystack.includes(normalize(`${term}s`));
    if (terms.some(matches)) hits.push(sectorId);
  }
  return hits.length === 1 ? hits[0] : null;
}

function answerIntel(parsed, store, intel) {
  const place = parsed.place;
  const sector = namedSectorInText(parsed.text);
  const country = place?.country || null;

  if (parsed.intent === 'graph' || parsed.intent === 'similar') {
    const anchor = companyInText(parsed.text, store);
    if (!anchor)
      return {
        intent: parsed.intent,
        answer:
          'Je n’ai pas reconnu d’entreprise de votre livre dans cette phrase. Nommez-la, ou lancez d’abord une recherche pour la collecter.',
        companies: [],
        view: null,
        stats: null,
        suggestions: ['je cherche les chocolatiers de ma ville'],
      };
    if (parsed.intent === 'similar') {
      const similar = intel.similar({ id: anchor.id }, 8);
      if (!similar.length)
        return {
          intent: 'similar',
          answer: `Aucune entreprise comparable à ${anchor.name} dans le livre pour l’instant.`,
          companies: [],
          view: null,
          stats: null,
          suggestions: ['combien d’entreprises par secteur à Lyon ?'],
        };
      return {
        intent: 'similar',
        answer: [
          `Entreprises les plus proches de ${anchor.name} (${sectorOf(anchor.sector).label}${anchor.city ? `, ${anchor.city}` : ''}) :`,
          ...similar.map(
            (entry) =>
              `· ${entry.name}${entry.city ? ` (${entry.city})` : ''} — proximité ${Math.round(entry.score * 100)}/100${entry.distanceKm !== null ? `, ${entry.distanceKm} km` : ''}`,
          ),
          'Score = similarité de fiche (effectif, revenu, complétude, contacts) + secteur + ville + proximité géographique. C’est une comparaison, pas une prédiction.',
        ].join('\n'),
        companies: similar
          .slice(0, 5)
          .map((entry) => ({ id: entry.id, name: entry.name })),
        view: Number.isFinite(anchor.lat)
          ? { lat: anchor.lat, lon: anchor.lon, height: 20000 }
          : null,
        stats: null,
        similar,
        suggestions: ['graphify ' + anchor.name, 'qui sont mes cibles ?'],
      };
    }
    const study = intel.graphify({ type: 'company', id: anchor.id });
    const graph = study.graph;
    const lines = [
      `Contexte construit pour ${anchor.name} — révision ${study.revision} de son graphe.`,
      `· ${graph.nodes.length} nœuds, ${graph.edges.length} relations ; ${formatCount(graph.neighbours.length)} voisins les plus proches.`,
      `· Secteur ${graph.metrics.sectorLabel}${graph.metrics.city ? ` · ${graph.metrics.city}` : ''} · ${graph.metrics.sectorPeers} entreprise(s) dans le secteur.`,
    ];
    if (graph.metrics.revenue)
      lines.push(
        `· Revenu ${formatMoney(graph.metrics.revenue)} (${graph.metrics.revenueBasis || 'origine non précisée'}).`,
      );
    if (graph.neighbours.length)
      lines.push(
        `· Voisins : ${graph.neighbours
          .slice(0, 4)
          .map((peer) => `${peer.name} (${Math.round(peer.score * 100)})`)
          .join(', ')}.`,
      );
    lines.push(
      graph.missing.length
        ? `· Dimensions absentes, à brancher par une source : ${graph.missing.join(', ')}.`
        : '· Toutes les dimensions déclarées ont au moins une donnée.',
    );
    return {
      intent: 'graph',
      answer: lines.join('\n'),
      companies: graph.neighbours
        .slice(0, 5)
        .map((peer) => ({ id: peer.id, name: peer.name })),
      view: Number.isFinite(anchor.lat)
        ? { lat: anchor.lat, lon: anchor.lon, height: 12000 }
        : null,
      stats: {
        revision: study.revision,
        nodes: graph.nodes.length,
        edges: graph.edges.length,
      },
      graph: {
        subjectKey: study.subjectKey,
        revision: study.revision,
        metrics: graph.metrics,
        missing: graph.missing,
        ml: graph.ml,
      },
      suggestions: [
        `similaires à ${anchor.name}`,
        'densité de ce secteur par ville',
      ],
    };
  }

  if (parsed.intent === 'tour') {
    const scopeRows = store.search({
      sector,
      city: place?.city || null,
      limit: 400,
    });
    const tour = intel.tour({
      sector,
      city: place?.city || null,
      start: place
        ? { lat: place.lat, lon: place.lon, name: place.label }
        : null,
      maxStops: 25,
    });
    if (!tour.stops.length)
      return {
        intent: 'tour',
        answer: 'Aucun arrêt localisé pour ce périmètre : rien à ordonner.',
        companies: [],
        view: null,
        stats: null,
        suggestions: ['je cherche les chocolatiers de ma ville'],
      };
    return {
      intent: 'tour',
      answer: [
        `Tournée proposée sur ${formatCount(tour.stops.length)} arrêt(s)${place ? ` depuis ${place.label}` : ''} : ${formatCount(tour.km)} km, environ ${formatCount(tour.minutes)} min à ${tour.speedKmH} km/h.`,
        ...tour.stops
          .slice(0, 8)
          .map(
            (stop) =>
              `${stop.order}. ${stop.name}${stop.city ? ` (${stop.city})` : ''}`,
          ),
        tour.note,
      ].join('\n'),
      companies: tour.stops
        .slice(0, 5)
        .map((stop) => ({ id: stop.id, name: stop.name })),
      view: place ? { lat: place.lat, lon: place.lon, height: 15000 } : null,
      stats: {
        km: tour.km,
        minutes: tour.minutes,
        stops: tour.stops.length,
        basis: tour.basis,
      },
      tour,
      suggestions: ['sectorise ce marché', 'part de marché vs population'],
    };
  }

  if (parsed.intent === 'territory') {
    const territory = intel.territory({ sector, country, cellKm: 2 });
    return {
      intent: 'territory',
      answer: [
        `Sectorisation ${sector ? sectorOf(sector).label : 'tous secteurs'} : ${formatCount(territory.topCells.length)} maille(s) les plus denses sur ${formatCount(territory.cells.length)} occupées, concentration ${territory.concentration} (HHI ${territory.hhi}).`,
        ...territory.topCells
          .slice(0, 6)
          .map(
            (cell) =>
              `· ${cell.lat}, ${cell.lon} — ${formatCount(cell.count)} entreprise(s), ${Math.round((cell.share || 0) * 100)} % du total${cell.dominantSector ? `, dominante ${sectorOf(cell.dominantSector).label}` : ''}`,
          ),
        territory.gaps.emptyCities.length
          ? `Villes de référence sans aucune fiche : ${territory.gaps.emptyCities.slice(0, 8).join(', ')}.`
          : 'Toutes les villes de référence ont au moins une fiche.',
        territory.note,
      ].join('\n'),
      companies: [],
      view: territory.core
        ? { lat: territory.core.lat, lon: territory.core.lon, height: 40000 }
        : null,
      stats: {
        cells: territory.cells.length,
        hhi: territory.hhi,
        located: territory.located,
      },
      territory,
      suggestions: ['part de marché vs population', 'planifie une tournée'],
    };
  }

  const reference = intel.reference({
    sector,
    country,
    weight: /pib|gdp/i.test(parsed.text) ? 'gdp' : 'population',
  });
  return {
    intent: 'reference',
    answer: [
      `Distribution réelle vs théorique (${sector ? sectorOf(sector).label : 'tous secteurs'}) — base : ${reference.label}.`,
      ...reference.rows
        .slice(0, 6)
        .map(
          (row) =>
            `· ${row.name} : ${formatCount(row.observed)} fiche(s), ${Math.round((row.observedShare || 0) * 100)} % du livre contre ${Math.round((row.theoreticalShare || 0) * 100)} % attendus (${row.points > 0 ? '+' : ''}${row.points} pts, indice ${row.index}).`,
        ),
      reference.over.length
        ? `Sur-représentées : ${reference.over
            .slice(0, 5)
            .map((row) => row.name)
            .join(', ')}.`
        : 'Aucune ville nettement sur-représentée.',
      reference.under.length
        ? `Sous-représentées : ${reference.under
            .slice(0, 5)
            .map((row) => row.name)
            .join(', ')}.`
        : 'Aucune ville nettement sous-représentée.',
      'Les poids théoriques sont des ordres de grandeur publiés (population d’agglomération, PIB/habitant national), jamais une mesure locale inventée.',
    ].join('\n'),
    companies: [],
    view: null,
    stats: { rows: reference.rows.length, weight: reference.weight },
    reference,
    suggestions: ['sectorise ce marché', 'planifie une tournée'],
  };
}

async function answerFind(parsed, store, agents) {
  const place = parsed.place;
  const sector = parsed.sector;
  const bbox = place ? bboxAround(place.lat, place.lon, place.radiusKm) : null;
  let rows = store.search({
    q: '',
    sector: sector === 'other' ? null : sector,
    city: place?.city || null,
    bbox,
    limit: 400,
  });
  // A named city outside the map view still filters by city name.
  if (place?.city && !bbox)
    rows = store.search({
      sector: sector === 'other' ? null : sector,
      city: place.city,
      limit: 400,
    });
  let liveNote = null;
  let queued = false;
  if (!rows.length && agents && place) {
    try {
      const result = await searchRegistry('osm', {
        lat: place.lat,
        lon: place.lon,
        radiusKm: place.radiusKm,
        sector: sector === 'other' ? 'other' : sector,
        limit: 120,
        signal: AbortSignal.timeout(25_000),
      });
      const written = store.upsertMany(
        result.companies.map((company) => ({
          ...company,
          sector: company.sector === 'other' ? sector : company.sector,
          city: company.city || place.city,
          country: company.country || place.country,
          enrichState: 'pending',
        })),
      );
      liveNote = `${formatCount(written)} fiche(s) importée(s) en direct depuis OpenStreetMap pour cette recherche.`;
      rows = store.search({
        sector: sector === 'other' ? null : sector,
        bbox,
        city: place.city,
        limit: 400,
      });
    } catch (error) {
      liveNote = `La collecte en direct n’a pas abouti (${error.message}). La tâche reste dans la file de l’agent 1 et l’enrichissement suivra.`;
      agents.queue?.({
        sector,
        city: place.city,
        at: { lat: place.lat, lon: place.lon, name: place.label },
      });
      queued = true;
    }
  }
  const label = sectorOf(sector).label;
  const where = place ? place.label : 'le monde entier';
  const demoCount = rows.filter((row) => row.demo).length;
  if (!rows.length) {
    if (!queued)
      agents?.queue?.({
        sector,
        city: place?.city,
        at: place
          ? { lat: place.lat, lon: place.lon, name: place.label }
          : null,
      });
    return {
      intent: 'find',
      answer: `Je n’ai encore aucune entreprise « ${label} » autour de ${where}. J’ai ajouté la recherche à la file de l’agent 1 : il la collectera au prochain cycle, puis l’agent 2 complétera chaque fiche (téléphone, e-mail, site, réseaux, produits).`,
      companies: [],
      view: place ? { lat: place.lat, lon: place.lon, height: 9000 } : null,
      stats: null,
      suggestions: [
        `analyse le marché ${label.toLowerCase()} à ${place?.label || 'Paris'}`,
        'où en sont les agents ?',
      ],
    };
  }
  const stats = summarize(rows);
  const top = rows
    .slice()
    .sort((left, right) => (right.completeness || 0) - (left.completeness || 0))
    .slice(0, 8);
  const withCoords = rows.filter((row) => row.lat != null && row.lon != null);
  const center = withCoords.length
    ? {
        lat:
          withCoords.reduce((sum, row) => sum + row.lat, 0) / withCoords.length,
        lon:
          withCoords.reduce((sum, row) => sum + row.lon, 0) / withCoords.length,
      }
    : place;
  const lines = [
    `${formatCount(rows.length)} entreprise(s) « ${label} » autour de ${where}.`,
    `Contact public connu : ${formatCount(stats.withContact)} · revenu estimé cumulé : ${formatMoney(stats.revenue) || 'non estimable'} · ${formatCount(stats.enriched)} fiche(s) enrichies.`,
  ];
  if (liveNote) lines.push(liveNote);
  if (demoCount)
    lines.push(
      `${formatCount(demoCount)} fiche(s) sont des exemples de démonstration, clairement marqués DÉMO.`,
    );
  lines.push(
    'Les afficher sur la carte : activez le calque « Business Intelligence ».',
  );
  return {
    intent: 'find',
    answer: lines.join('\n'),
    companies: top.map(companyCard),
    view: center
      ? {
          lat: center.lat,
          lon: center.lon,
          height: Math.max(2500, (place?.radiusKm || 12) * 900),
        }
      : null,
    stats,
    suggestions: [
      `qui sont les clients potentiels des ${label.toLowerCase()} ici ?`,
      'montre les fiches les plus complètes',
    ],
  };
}

function summarize(rows) {
  let revenue = 0;
  let revenueReported = 0;
  let employees = 0;
  let withContact = 0;
  let enriched = 0;
  const bySector = {};
  for (const row of rows) {
    if (Number.isFinite(row.revenue)) {
      revenue += row.revenue;
      if (row.revenueBasis === 'reported') revenueReported++;
    }
    if (Number.isFinite(row.employees)) employees += row.employees;
    if (row.phone || row.email || row.linkedin) withContact++;
    if (row.enrichState === 'enriched') enriched++;
    bySector[row.sector] = (bySector[row.sector] || 0) + 1;
  }
  return {
    total: rows.length,
    revenue,
    revenueReported,
    employees,
    withContact,
    enriched,
    bySector,
  };
}

function answerMetrics(parsed, store) {
  const place = parsed.place;
  const bbox = place ? bboxAround(place.lat, place.lon, place.radiusKm) : null;
  const scope = {
    sector: parsed.sector === 'other' ? null : parsed.sector,
    city: place?.city || null,
    country: place?.country || parsed.country || null,
    bbox,
  };
  const summary = store.summary(scope);
  if (!summary.total)
    return {
      intent: 'metrics',
      answer: `Aucune donnée pour ce périmètre (${place?.label || 'monde'}). Lancez d’abord une recherche : « je cherche les chocolatiers de ${place?.label || 'ma ville'} ».`,
      companies: [],
      view: place ? { lat: place.lat, lon: place.lon, height: 20000 } : null,
      stats: null,
      suggestions: ['je cherche les chocolatiers de ma ville'],
    };
  // Six cards for the panel, but the counters above come from SQL over the
  // whole book: an import of 1.18 M rows must not report its 5,000-row page.
  const rows = store.search({ ...scope, limit: 6 });
  const stats = {
    total: summary.total,
    revenue: summary.revenue,
    revenueReported: summary.revenueReported,
    employees: summary.employees,
    withContact: summary.withContact,
    enriched: summary.enriched,
    bySector: Object.fromEntries(
      summary.bySector.map((entry) => [entry.sector, entry.count]),
    ),
  };
  const segments = summary.bySector.slice(0, 8).map((entry) => ({
    sector: entry.sector,
    label: sectorOf(entry.sector).label,
    count: entry.count,
    revenue: entry.revenue,
  }));
  const lines = [
    `${formatCount(stats.total)} entreprise(s) sur ce périmètre${place ? ` (${place.label})` : ''}.`,
    `Revenu estimé cumulé : ${formatMoney(stats.revenue) || 'non estimable'} — dont ${formatCount(stats.revenueReported)} fiche(s) avec un chiffre publié, le reste étant estimé secteur × effectif.`,
    `Effectifs cumulés connus : ${formatCount(stats.employees)} · contacts publics : ${formatCount(stats.withContact)} · fiches enrichies : ${formatCount(stats.enriched)}.`,
    ...segments.map(
      (segment) =>
        `· ${segment.label} : ${formatCount(segment.count)} entreprise(s), ${formatMoney(segment.revenue) || 'revenu inconnu'}`,
    ),
  ];
  return {
    intent: 'metrics',
    answer: lines.join('\n'),
    companies: rows.slice(0, 6).map(companyCard),
    view: place ? { lat: place.lat, lon: place.lon, height: 12000 } : null,
    stats: { ...stats, segments },
    suggestions: ['qui sont mes cibles ?', 'où en sont les agents ?'],
  };
}

function answerTargets(parsed, store) {
  const profile = profileFromQuestion(parsed, store);
  const country = profile.company?.country || parsed.country || null;
  const origin =
    profile.company && profile.company.lat != null
      ? { lat: profile.company.lat, lon: profile.company.lon }
      : parsed.place;
  const universe = store.search({ limit: 5000 });
  const scored = universe
    .filter(
      (row) => row.sector !== profile.sector || row.id !== profile.company?.id,
    )
    .map((row) => scoreTarget(row, profile, origin))
    .filter((row) => row.score > 0)
    .sort((left, right) => right.score - left.score);
  const segments = profile.segments
    .map((segment) => {
      const members = universe.filter((row) => row.sector === segment.sector);
      return {
        ...segment,
        label: sectorOf(segment.sector).label,
        count: members.length,
        revenue: members.reduce(
          (sum, row) => sum + (Number.isFinite(row.revenue) ? row.revenue : 0),
          0,
        ),
        employees: members.reduce(
          (sum, row) =>
            sum + (Number.isFinite(row.employees) ? row.employees : 0),
          0,
        ),
        examples: members
          .slice()
          .sort(
            (left, right) =>
              (right.completeness || 0) - (left.completeness || 0),
          )
          .slice(0, 3)
          .map((row) => row.name),
      };
    })
    .filter((segment) => segment.count > 0);
  const addressable = segments.reduce(
    (sum, segment) => sum + segment.revenue,
    0,
  );
  const headline = profile.company
    ? `Profil retenu : ${profile.company.name} (${sectorOf(profile.company.sector).label}${profile.company.city ? `, ${profile.company.city}` : ''}).`
    : `Profil retenu : ${profile.label}${profile.subsector ? ` — ${profile.subsector}` : ''}${country ? ` (${country})` : ''}.`;
  const lines = [
    headline,
    addressable
      ? `Marché adressable dans le livre actuel : ${formatMoney(addressable)} de revenu estimé cumulé, ${formatCount(
          segments.reduce((sum, segment) => sum + segment.count, 0),
        )} entreprise(s) réparties sur ${formatCount(segments.length)} segment(s) acheteur(s).`
      : 'Le livre ne contient pas encore d’acheteurs pour ce profil : ajoutez une recherche de secteur, ou lancez la collecte sur la zone.',
    ...segments.map(
      (segment) =>
        `· ${segment.label} — fit ${Math.round(segment.weight * 100)}/100, ${formatCount(segment.count)} entreprise(s), ${formatMoney(segment.revenue) || 'revenu inconnu'}${segment.examples.length ? ` — ex. ${segment.examples.join(', ')}` : ''}`,
    ),
    scored.length
      ? `Meilleures cibles individuelles : ${scored
          .slice(0, 5)
          .map((row) => `${row.name} (${row.score}/100)`)
          .join(' · ')}.`
      : null,
    'Prochaine étape : faites enrichir ces cibles par l’agent 2 (contacts, produits, effectifs), puis relancez la question — le classement s’affine à chaque fiche complétée.',
  ].filter(Boolean);
  const located = scored.filter((row) => row.lat != null && row.lon != null);
  const center = located.length
    ? {
        lat:
          located.slice(0, 60).reduce((sum, row) => sum + row.lat, 0) /
          Math.min(located.length, 60),
        lon:
          located.slice(0, 60).reduce((sum, row) => sum + row.lon, 0) /
          Math.min(located.length, 60),
      }
    : origin;
  return {
    intent: 'targets',
    answer: lines.join('\n'),
    companies: scored.slice(0, 10).map(companyCard),
    view: center ? { lat: center.lat, lon: center.lon, height: 200000 } : null,
    stats: { ...summarize(scored), segments, addressable },
    profile: {
      sector: profile.sector,
      label: profile.label,
      company: profile.company ? companyCard(profile.company) : null,
    },
    suggestions: [
      'montre les fiches les plus complètes',
      'où en sont les agents ?',
    ],
  };
}

/** Human-readable sector list for the panel's legend. */
/**
 * Overlapping records across sources, reported and never merged. The figure that
 * matters is how many rows are redundant, not how many groups exist.
 */
/**
 * "Which registers can I download?" — answered from the bulk catalogue, with
 * the licence and the command rather than a promise that every file is small.
 */
function answerBulk() {
  const coverage = bulkCoverage();
  const direct = BULK_DIRECTORIES.filter((entry) => entry.access === 'direct');
  const lines = [
    `${coverage.total} annuaires publient un fichier complet, dans ${coverage.countriesCount} pays (audit du ${coverage.auditDate}).`,
    `${coverage.direct} sont téléchargeables directement, ${coverage.pages} passent par une page dont le nom de fichier change, ${coverage.apis} par une API complète.`,
    `Les plus gros : ${BULK_DIRECTORIES.filter((entry) =>
      ['GB', 'FR', 'BR', 'US', 'NO'].includes(entry.country),
    )
      .slice(0, 5)
      .map((entry) => `${entry.label} (${entry.format})`)
      .join(' · ')}.`,
    `${BULK_BLOCKED.length} produits équivalents restent payants ou sous contrat (${BULK_BLOCKED.slice(
      0,
      4,
    )
      .map((entry) => entry.label)
      .join(', ')}…) : ils ne sont pas comptés comme disponibles.`,
    'Commande : node scripts/directories.mjs list · resolve <id> · download <id>. Le plafond par défaut est de 512 Mo et chaque fichier est haché avant d’être écrit dans .gev/directories.',
    'Chaque entrée porte sa licence : OGL, CC BY, Licence Ouverte, NLOD, domaine public. Une fiche issue d’un dump garde sa provenance et sa date de téléchargement.',
  ];
  return {
    intent: 'bulk',
    answer: lines.join('\n'),
    companies: [],
    view: null,
    stats: {
      total: coverage.total,
      countries: coverage.countriesCount,
      direct: direct.length,
      blocked: coverage.blocked,
      auditDate: coverage.auditDate,
    },
    suggestions: [
      'quelles sources marchent sans compte ?',
      'quels registres sont ouverts ?',
      'où manque-t-il des sources ?',
    ],
  };
}

/**
 * "Which sources work without an account?" — answered from the audited
 * catalogue, with the count of countries that have a national keyless route and
 * the names of the sources that refuse anonymous callers, so the answer cannot
 * be mistaken for a promise of full coverage.
 */
function answerKeyless() {
  const coverage = keylessCoverage();
  const world = KEYLESS_SOURCES.filter((entry) => entry.scope === 'world');
  const regional = KEYLESS_SOURCES.filter((entry) => entry.scope === 'EU');
  const national = KEYLESS_SOURCES.filter(
    (entry) => !['world', 'EU'].includes(entry.scope),
  );
  const shown = national.slice(0, 10);
  const lines = [
    `${KEYLESS_SOURCES.length} sources d’entreprises répondent sans compte ni clé (audit du ${AUDIT_DATE}).`,
    `Monde : ${world.map((entry) => entry.label).join(', ')}.`,
    regional.length
      ? `Europe : ${regional.map((entry) => entry.label).join(', ')}.`
      : null,
    `${coverage.countriesCount} pays ont en plus une source nationale sans compte : ${shown
      .map((entry) => `${entry.scope} (${entry.label})`)
      .join(
        ', ',
      )}${national.length > shown.length ? ` et ${national.length - shown.length} autres` : ''}.`,
    `${ACCOUNT_REQUIRED.length} sources très citées demandent un compte ou une clé (${ACCOUNT_REQUIRED.slice(
      0,
      6,
    )
      .map((entry) => entry.label)
      .join(
        ', ',
      )}${ACCOUNT_REQUIRED.length > 6 ? '…' : ''}) : elles restent hors du plan tant que la clé manque.`,
    `La couverture mondiale ne dépend donc pas de 200 comptes : GLEIF et Wikidata passent les frontières, les API nationales ne servent qu’à préciser une fiche.`,
  ].filter(Boolean);
  return {
    intent: 'keyless',
    answer: lines.join('\n'),
    companies: [],
    view: null,
    stats: {
      total: coverage.total,
      countries: coverage.countriesCount,
      world: coverage.world,
      regional: coverage.regional,
      byKind: coverage.byKind,
      accountRequired: coverage.accountRequired,
      auditDate: coverage.auditDate,
    },
    suggestions: [
      'quels registres sont ouverts ?',
      'où manque-t-il des sources ?',
      'débloque le Portugal',
    ],
  };
}

function answerDuplicates(store) {
  let rows = [];
  try {
    rows =
      typeof store.search === 'function' ? store.search({ limit: 5000 }) : [];
  } catch {
    rows = [];
  }
  const report = duplicateGroups(rows);
  if (!report.groups_count)
    return {
      intent: 'duplicates',
      answer: `Aucun doublon probable sur ${rows.length} fiche(s) : les noms normalisés et les pays ne se répètent pas.`,
      companies: [],
      view: null,
      stats: { total: rows.length, groups: 0, redundant: 0 },
      suggestions: ['quels registres sont ouverts ?', 'lance la meute'],
    };
  const lines = [
    `${report.groups_count} groupe(s) de doublons probables, soit ${report.duplicate_rows} fiche(s) redondante(s) sur ${rows.length}.`,
    `Aucune fusion automatique : une fusion choisit une adresse, un téléphone et une source, et cette décision se prend sur la fiche.`,
    ...report.groups
      .slice(0, 6)
      .map(
        (group) =>
          `• ${group.name}${group.city ? ` (${group.city})` : ''} ×${group.count}${group.sources.length ? ` — ${group.sources.join(', ')}` : ''}`,
      ),
  ];
  return {
    intent: 'duplicates',
    answer: lines.join('\n'),
    companies: [],
    view: null,
    stats: {
      total: rows.length,
      groups: report.groups_count,
      redundant: report.duplicate_rows,
      top: report.groups.slice(0, 6),
    },
    suggestions: [
      'quels registres couvrent ce pays ?',
      'où manque-t-il des sources ?',
    ],
  };
}

/**
 * The world's registers, answered from the directory rather than from memory.
 * A named register gets its own sheet; otherwise the answer is coverage plus the
 * countries where the book has records but no machine access — the actionable gap.
 */
function answerRegisters(parsed, store) {
  const counts = bookCountsByCountry(store);
  const coverage = registerCoverage(counts);
  const named =
    registerNamedInText(parsed.text) ||
    registerFor(parsed.country) ||
    registerFor(countryNamedInText(parsed.text));
  if (named) {
    const unlock = unlockPath(named.country);
    const book = counts[named.country] || 0;
    const lines = [
      `${countryLabel(named.country, named.name)} — ${named.register} (${named.operator}).`,
      `Accès : ${ACCESS_LABELS[named.access] || named.access}.`,
      `Ce que le registre publie : ${named.fields.join(', ')}.`,
      named.note,
      book
        ? `${book} fiche(s) du livre viennent de ce pays.`
        : 'Aucune fiche de ce pays au livre pour l’instant.',
      unlock.action ? `Pour aller plus loin : ${unlock.action}` : null,
      named.api
        ? `Point d’entrée : ${named.api}`
        : `Point d’entrée : ${named.url}`,
    ].filter(Boolean);
    return {
      intent: 'registers',
      answer: lines.join('\n'),
      companies: [],
      view: null,
      stats: {
        country: named.country,
        register: named.register,
        access: named.access,
        book,
        blocked: Boolean(unlock.blocker),
      },
      suggestions: [
        'où manque-t-il des sources ?',
        'débloque l’accès au registre du Portugal',
        'lance la meute',
      ],
    };
  }
  const totals = coverage.byAccess;
  const open = coverage.countries.filter((entry) => !entry.blocked);
  const lines = [
    `${coverage.directory} pays cartographiés, ${coverage.machineReadable} registres joignables par machine (${open.length} pays sans blocage).`,
    `Téléchargeables : ${totals['open-bulk']} · API ouvertes : ${totals['open-api']} · recherche seule : ${totals.search} · payants : ${totals.paid} · fragmentés : ${totals.fragmented}.`,
    `Sources transverses : ${coverage.global.map((entry) => entry.name).join(', ')}.`,
  ];
  if (coverage.gaps.length) {
    lines.push(
      `Écarts prioritaires (fiches au livre, pas d’accès machine) : ${coverage.gaps
        .slice(0, 6)
        .map(
          (entry) =>
            `${countryLabel(entry.country, entry.name)} (${entry.book})`,
        )
        .join(', ')}.`,
    );
    lines.push(`Pour le premier : ${coverage.gaps[0].action}`);
  }
  const plan = collectionPlan({ bookByCountry: counts });
  lines.push(
    `Plan de l’agent 1 : ${plan.filter((step) => step.order === 1).length} jeux à télécharger, ${plan.filter((step) => step.order === 2).length} API à appeler, ${plan.filter((step) => step.order === 3).length} accès à demander.`,
  );
  return {
    intent: 'registers',
    answer: lines.join('\n'),
    companies: [],
    view: null,
    stats: {
      directory: coverage.directory,
      machineReadable: coverage.machineReadable,
      byAccess: totals,
      gaps: coverage.gaps.slice(0, 10).map((entry) => ({
        country: entry.country,
        name: entry.name,
        book: entry.book,
        blocker: entry.blocker,
      })),
    },
    suggestions: [
      'quels registres couvrent le Kenya ?',
      'où manque-t-il des sources ?',
      'lance la meute',
    ],
  };
}

const UNLOCK_PATTERN =
  /\b(d[ée]bloque[rz]?|obtenir l.acc[èe]s|demande[rz]? l.acc[èe]s|ouvre l.acc[èe]s|unlock)\b/i;

/**
 * A message that asks for access to a blocked register. Pure: it decides what to
 * file, the caller files it. A register that is already open needs no request.
 */
export function registerUnlockRequest(message) {
  const text = String(message || '');
  if (!UNLOCK_PATTERN.test(text)) return null;
  const register =
    registerNamedInText(text) || registerFor(countryNamedInText(text));
  if (!register) return null;
  const unlock = unlockPath(register.country);
  const label = countryLabel(register.country, register.name);
  return {
    country: register.country,
    register: register.register,
    alreadyOpen: !unlock.blocker,
    blocker: unlock.blocker,
    title: `Accès ${register.register} — ${label}`,
    detail:
      unlock.action ||
      `${register.register} est déjà accessible par machine : aucune demande n’est nécessaire.`,
  };
}

/** Agent 2 at swarm pace: state, mandates, and what it has written. */
function answerSwarm(store, swarm) {
  const pending =
    typeof store.count === 'function'
      ? store.count("WHERE enrich_state = 'pending'")
      : 0;
  const status = swarm?.() || null;
  if (!status)
    return {
      intent: 'swarm',
      answer: `La meute n’est pas exposée par ce serveur. ${pending} fiche(s) attendent un complément.`,
      companies: [],
      view: null,
      stats: { pending },
      suggestions: [
        'où en sont les agents ?',
        'quels registres sont ouverts ?',
      ],
    };
  const lanes = status.laneState || [];
  const lines = [
    status.running
      ? `Meute active : ${status.lanes} couloirs, ${status.stats.processed} fiche(s) traitées, ${status.stats.filled} champ(s) écrits avec provenance.`
      : `Meute prête : ${status.lanes} couloirs, arrêtée. ${pending} fiche(s) en attente.`,
    `Mandats : ${status.mandates.map((mandate) => `${mandate.id} (${mandate.fields.length} champs)`).join(' · ')}.`,
    lanes.length
      ? `Dernier passage : ${lanes
          .map((lane) => `couloir ${lane.id} ${lane.processed}/${lane.filled}`)
          .join(' · ')}.`
      : null,
    status.stats.failures
      ? `${status.stats.failures} échec(s) enregistré(s) ; un site mort n’arrête pas la meute.`
      : null,
    status.running
      ? 'Chaque champ porte son couloir, sa source et sa confiance dans l’evidence de la fiche.'
      : 'Pour la lancer : POST /api/businesses/swarm { action: "start" }.',
  ].filter(Boolean);
  return {
    intent: 'swarm',
    answer: lines.join('\n'),
    companies: [],
    view: null,
    stats: {
      ...status.stats,
      pending,
      lanes: status.lanes,
      running: status.running,
    },
    suggestions: [
      'lance la meute',
      'où en sont les agents ?',
      'quels registres sont ouverts ?',
    ],
  };
}

/** Country counts for the whole book, tolerant of a store stub in tests. */
function bookCountsByCountry(store) {
  if (!store || typeof store.query !== 'function') return {};
  try {
    const rows = store.query(
      "SELECT country, COUNT(*) AS total FROM companies WHERE country IS NOT NULL AND country <> '' GROUP BY country",
    );
    return Object.fromEntries(rows.map((row) => [row.country, row.total]));
  } catch {
    return {};
  }
}

export function sectorLegend() {
  return Object.values(SECTORS).map(({ id, label, color }) => ({
    id,
    label,
    color,
  }));
}
