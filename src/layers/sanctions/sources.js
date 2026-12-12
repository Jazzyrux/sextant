/**
 * Les trois listes de sanctions : identifiants, mentions, recherche.
 *
 * Une ligne par liste, avec ce que la couche a besoin de savoir d'elle : le
 * nom qu'on affiche, la phrase de licence, l'adresse de recherche quand la
 * source en publie une. Aucun lecteur HTTP ici : la couche lit chaque liste par
 * `readWorldEntry`, donc par la route du catalogue.
 */
import { msg } from '../../i18n/marker.js';

export const SANCTIONS_UK_ENTRY_ID = 'sanctions-uk';
export const SANCTIONS_EU_ENTRY_ID = 'sanctions-eu';
export const SANCTIONS_OFAC_ENTRY_ID = 'sanctions';

const UK_SEARCH = 'https://search-uk-sanctions-list.service.gov.uk/?q=';

/** Une liste : son identifiant, son nom, sa recherche, sa licence de secours. */
export const SOURCES = Object.freeze([
  Object.freeze({
    id: SANCTIONS_UK_ENTRY_ID,
    label: msg('United Kingdom'),
    searchUrl: UK_SEARCH,
    licence: 'Open Government Licence v3',
  }),
  Object.freeze({
    id: SANCTIONS_EU_ENTRY_ID,
    label: msg('European Union'),
    searchUrl: '',
    licence: 'Décision 2011/833/EU',
  }),
  Object.freeze({
    id: SANCTIONS_OFAC_ENTRY_ID,
    label: msg('United States (OFAC)'),
    searchUrl: '',
    licence: 'U.S. Public Domain (OFAC)',
  }),
]);

const BY_ID = new Map(SOURCES.map((source) => [source.id, source]));

const DAY = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "11/12/2026" pour une date ISO, la chaîne telle quelle sinon. */
function dayOf(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value || '') : DAY.format(date);
}

/**
 * Une ligne de liste : son nom, son compte, sa date, sa licence.
 *
 * `null` pour un compte non lu : une liste qui n'a pas répondu ne vaut pas zéro.
 */
export function describeSource(source = {}) {
  const parts = [source.label || sourceLabel(source.id)];
  parts.push(
    source.count === null || source.count === undefined
      ? msg('non lue')
      : `${source.count} ${msg('fiches')}`,
  );
  if (source.updatedAt) parts.push(dayOf(source.updatedAt));
  if (source.license) parts.push(source.license);
  return parts.filter(Boolean).join(' · ');
}

/** Les trois lignes, dans l'ordre des listes : le panneau les montre ensemble. */
export function describeSources(sources = []) {
  return sources.map(describeSource).join(' — ');
}

/** La définition d'une liste, ou null pour un identifiant inconnu. */
export function sourceOf(id) {
  return BY_ID.get(String(id || '')) || null;
}

/** Le nom affichable d'une liste ; un identifiant inconnu reste lisible. */
export function sourceLabel(id) {
  return sourceOf(id)?.label || String(id || '');
}

/** Minuscules, sans accent : « Bélarus » et « Belarus » se trouvent pareil. */
export function fold(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Cherche un nom dans les trois listes.
 *
 * Chaque résultat porte sa liste (`sourceLabel`), parce qu'un même nom peut
 * figurer dans deux listes : le lecteur doit voir laquelle a répondu.
 *
 * @returns {{query: string, matches: object[], byList: Record<string, number>, limited: boolean}}
 */
export function searchSanctions(records, query, { limit = 50 } = {}) {
  const needle = fold(query);
  const empty = { query: String(query || ''), matches: [], byList: {}, limited: false };
  if (!needle) return empty;
  const matches = [];
  let limited = false;
  for (const record of records) {
    const haystack = fold(
      [record?.name, record?.givenName, record?.nonLatin].filter(Boolean).join(' '),
    );
    if (!haystack.includes(needle)) continue;
    if (matches.length >= limit) {
      limited = true;
      break;
    }
    matches.push(record);
  }
  const byList = {};
  for (const match of matches)
    byList[match.sourceLabel] = (byList[match.sourceLabel] || 0) + 1;
  return { query: String(query || ''), matches, byList, limited };
}
