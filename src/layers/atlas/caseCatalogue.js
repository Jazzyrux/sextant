/* ATLAS — catalogue de 10 000 cas d'usage B2B (pièce 1).
 *
 * Logique pure partagée par la route Worker, les scripts de génération /
 * vérification et les tests : clé d'unicité, recherche texte, filtres,
 * pagination et export CSV. Aucun accès DOM, réseau ou Node.
 */

export const CASE_CATALOGUE_LIMIT = 10000;
export const CASE_CATALOGUE_PAGE_SIZE = 40;
export const CASE_CATALOGUE_MAX_PAGE_SIZE = 200;

export const CASE_CSV_COLUMNS = [
  'id',
  'famille',
  'secteur',
  'client',
  'decision',
  'sortie',
  'sources',
  'pourquoi_pas_maps',
  'livrable',
  'prix_indicatif',
  'territoire',
  'territoire_code',
  'methode',
  'simulation_type',
  'simulation_libelle',
  'simulation_zone',
  'simulation_niveau',
  'simulation_critere_score',
  'simulation_seuils',
  'simulation_filtres',
  'simulation_rendu',
];

const ACCENTS = /[\u0300-\u036f]/g;

/** Normalise une chaîne pour la recherche et les comparaisons insensibles aux accents et à la casse. */
export function normalizeText(value) {
  return String(value ?? '').normalize('NFD').replace(ACCENTS, '').toLowerCase().trim();
}

/**
 * Clé d'unicité du cahier des charges : secteur + décision + territoire + méthode.
 * Le territoire et la méthode sont lus dans les champs de premier niveau, avec
 * repli sur le bloc `simulation`.
 */
export function caseKey(item) {
  const territory = item?.territoire ?? item?.simulation?.parametres?.zone ?? '';
  const method = item?.methode ?? item?.simulation?.type ?? '';
  return [item?.secteur, item?.decision, territory, method].map(normalizeText).join('|');
}

/** Lit les filtres d'une query string (URLSearchParams) ou d'un objet simple. */
export function normalizeCatalogueFilters(input = {}) {
  const get = (key) => (typeof input?.get === 'function' ? input.get(key) : input?.[key]);
  return {
    q: String(get('q') ?? '').trim(),
    famille: String(get('famille') ?? '').trim(),
    secteur: String(get('secteur') ?? '').trim(),
    type: String(get('type') ?? '').trim(),
    source: String(get('source') ?? '').trim(),
  };
}

const haystacks = new WeakMap();

/** Texte cherchable d'un cas : tous les champs lisibles et les paramètres de simulation. */
export function caseHaystack(item) {
  if (item && typeof item === 'object') {
    const cached = haystacks.get(item);
    if (cached !== undefined) return cached;
  }
  const params = item?.simulation?.parametres || {};
  const text = [
    item?.id,
    item?.famille,
    item?.secteur,
    item?.client,
    item?.decision,
    item?.sortie,
    Array.isArray(item?.sources) ? item.sources.join(' ') : '',
    item?.pourquoi_pas_maps,
    item?.livrable,
    item?.prix_indicatif,
    item?.territoire,
    item?.territoire_code,
    item?.methode,
    item?.simulation?.type,
    params.zone,
    params.critere_score,
    params.rendu,
    params.seuils ? JSON.stringify(params.seuils) : '',
    params.filtres ? JSON.stringify(params.filtres) : '',
  ].filter(Boolean).join(' ');
  const normalized = normalizeText(text);
  if (item && typeof item === 'object') haystacks.set(item, normalized);
  return normalized;
}

function matchesAlias(value, filter, entries, key) {
  if (!filter) return true;
  const needle = normalizeText(filter);
  if (normalizeText(value) === needle) return true;
  if (!Array.isArray(entries)) return false;
  const entry = entries.find((row) => ['id', 'label', 'nom', 'libelle', 'type'].some((field) => normalizeText(row?.[field]) === needle));
  return Boolean(entry && normalizeText(entry[key] ?? entry.label ?? entry.nom) === normalizeText(value));
}

function sourceFilterMatches(item, sourceFilter, index) {
  if (!sourceFilter) return true;
  const sources = Array.isArray(item?.sources) ? item.sources : [];
  const needle = normalizeText(sourceFilter);
  if (sources.some((name) => normalizeText(name) === needle)) return true;
  if (!Array.isArray(index?.sources)) return false;
  const resolved = index.sources.find((row) => ['id', 'nom', 'libelle'].some((field) => normalizeText(row?.[field]) === needle));
  if (!resolved) return false;
  return sources.some((name) => normalizeText(name) === normalizeText(resolved.nom) || normalizeText(name) === normalizeText(resolved.id));
}

/** Un cas correspond si tous les filtres renseignés correspondent (ET logique). */
export function matchesCase(item, filters = {}, index = null) {
  const f = normalizeCatalogueFilters(filters);
  if (f.q) {
    const needle = normalizeText(f.q);
    const haystack = caseHaystack(item);
    const loose = (s) => s.replace(/[^a-z0-9]+/g, ' ').trim();
    if (!haystack.includes(needle) && !loose(haystack).includes(loose(needle))) return false;
  }
  if (!matchesAlias(item?.famille, f.famille, index?.facets?.families || index?.families, 'label')) return false;
  if (!matchesAlias(item?.secteur, f.secteur, index?.facets?.sectors || index?.sectors, 'label')) return false;
  if (f.type) {
    const needle = normalizeText(f.type);
    const types = index?.facets?.simulationTypes || index?.simulationTypes;
    const resolved = Array.isArray(types)
      ? types.find((row) => normalizeText(row?.id) === needle || normalizeText(row?.label) === needle)
      : null;
    const accepted = new Set([needle, normalizeText(resolved?.id), normalizeText(resolved?.label)].filter(Boolean));
    if (!accepted.has(normalizeText(item?.simulation?.type))) return false;
  }
  if (!sourceFilterMatches(item, f.source, index)) return false;
  return true;
}

/** Filtre la liste complète, en conservant l'ordre du catalogue. */
export function filterCases(cases, filters = {}, index = null) {
  const list = Array.isArray(cases) ? cases : [];
  const f = normalizeCatalogueFilters(filters);
  if (!f.q && !f.famille && !f.secteur && !f.type && !f.source) return list;
  return list.filter((item) => matchesCase(item, f, index));
}

/** Pagination bornée (1..pages), sans dépendance à l'index de la liste. */
export function paginateCases(cases, { page = 1, limit = CASE_CATALOGUE_PAGE_SIZE } = {}) {
  const list = Array.isArray(cases) ? cases : [];
  const cleanLimit = Number.isFinite(Number(limit))
    ? Math.max(0, Math.min(CASE_CATALOGUE_MAX_PAGE_SIZE, Math.trunc(Number(limit))))
    : CASE_CATALOGUE_PAGE_SIZE;
  const totalPages = cleanLimit > 0 ? Math.max(1, Math.ceil(list.length / cleanLimit)) : 1;
  const cleanPage = Number.isFinite(Number(page))
    ? Math.max(1, Math.min(totalPages, Math.trunc(Number(page))))
    : 1;
  const start = cleanLimit > 0 ? (cleanPage - 1) * cleanLimit : 0;
  const slice = cleanLimit > 0 ? list.slice(start, start + cleanLimit) : [];
  return {
    total: list.length,
    page: cleanPage,
    limit: cleanLimit,
    pages: totalPages,
    start,
    end: Math.min(list.length, start + slice.length),
    cases: slice,
  };
}

/** Échappement RFC 4180 : guillemets doublés, champs à virgule/retour ligne entourés. */
export function csvEscape(value) {
  const s = value == null ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Nom de fichier daté de l'export CSV. */
export function caseCsvFilename(date = new Date()) {
  const iso = (date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date()).toISOString();
  return `atlas-cas-10000-${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 16).replace(':', '')}.csv`;
}

/** Ligne CSV d'un cas, avec libellés des sources, types et seuils lisibles. */
export function caseCsvRow(item, index = null) {
  const params = item?.simulation?.parametres || {};
  const types = index?.facets?.simulationTypes || index?.simulationTypes || [];
  const typeMeta = types.find((row) => row.id === item?.simulation?.type);
  const sourcesMeta = Array.isArray(index?.sources)
    ? index.sources
    : index?.facets?.sources || [];
  const sourceLabels = (Array.isArray(item?.sources) ? item.sources : []).map((name) => {
    const meta = sourcesMeta.find((row) => normalizeText(row?.nom) === normalizeText(name) || normalizeText(row?.id) === normalizeText(name));
    return meta?.libelle || name;
  });
  return [
    item?.id,
    item?.famille,
    item?.secteur,
    item?.client,
    item?.decision,
    item?.sortie,
    sourceLabels.join(' ; '),
    item?.pourquoi_pas_maps,
    item?.livrable,
    item?.prix_indicatif,
    item?.territoire,
    item?.territoire_code,
    item?.methode,
    item?.simulation?.type,
    typeMeta?.label || '',
    params.zone,
    params.niveau,
    params.critere_score,
    params.seuils ? JSON.stringify(params.seuils) : '',
    params.filtres ? JSON.stringify(params.filtres) : '',
    params.rendu,
  ];
}

/** Export CSV complet (BOM UTF-8, CRLF, en-tête). */
export function toCatalogueCsv(cases, index = null) {
  const header = CASE_CSV_COLUMNS.map(csvEscape).join(',');
  const body = (Array.isArray(cases) ? cases : []).map((item) => caseCsvRow(item, index).map(csvEscape).join(','));
  return `\uFEFF${[header, ...body].join('\r\n')}\r\n`;
}

/** Périmètre territorial d'un cas : France métropolitaine, DOM ou étranger. */
export function territoireScope(item) {
  const level = item?.simulation?.parametres?.niveau || '';
  let scope = 'inconnu';
  let pays = null;
  if (level === 'departement' || level === 'commune' || level === 'epci') {
    const code = String(item?.territoire_code || '');
    const insee = (/^FR-(?:DOM|[A-Z]+)-([0-9A-Z]+)/.exec(code)?.[1] || '').toUpperCase();
    if (code.startsWith('FR-DOM-') || /^97[1-6]/.test(insee)) scope = 'dom';
    else if (code.startsWith('FR-')) scope = 'metropole';
  } else if (level === 'region') {
    scope = 'etranger';
    pays = String(item?.territoire || '').split(' — ')[0].trim();
  }
  return { scope, niveau: level || 'inconnu', pays };
}

/** Construit la facet list à partir de l'index (sans recalcul côté route). */
export function catalogueFacets(index) {
  return {
    families: index?.families || [],
    sectors: index?.sectors || [],
    simulationTypes: index?.simulationTypes || [],
    sources: index?.sources || [],
    territoires: index?.territoires || null,
  };
}
