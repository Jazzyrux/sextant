/* L'index de recherche des couches : ce que chaque couche est, dit une fois.
 *
 * Une couche entre dans l'index même sans données : `donnees.disponible` le
 * dit, et la recherche la garde. Les noms viennent des treize catalogues de
 * langue, les rendus et les limites de la fiche de qualification quand elle
 * existe. Ce module ne lit rien : il range ce qu'on lui donne, sans horloge,
 * pour que deux constructions du même dépôt rendent le même octet.
 */

/** Les douze champs de langue que le site sait servir. */
export const SEARCH_LOCALES = Object.freeze([
  'ar',
  'de',
  'en',
  'es',
  'fr',
  'he',
  'it',
  'ja',
  'pt',
  'ru',
  'sv',
  'uk',
  'zh-CN',
  'zh-Hant',
]);

const STOPWORDS = new Set([
  'avec',
  'chaque',
  'cette',
  'comme',
  'dans',
  'des',
  'elle',
  'entre',
  'from',
  'leur',
  'les',
  'mais',
  'pour',
  'plus',
  'sans',
  'sont',
  'sur',
  'that',
  'the',
  'une',
  'avec',
  'tout',
  'tous',
  'when',
  'with',
]);

/** Les mots utiles d'une phrase : de quoi trouver « uranium » dans « centrales nucléaires ». */
export function words(text, max = 32) {
  const seen = new Set();
  const out = [];
  for (const raw of String(text || '').split(/[^\p{L}\p{N}]+/u)) {
    const word = raw.toLowerCase();
    if (word.length < 3 || STOPWORDS.has(word) || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= max) break;
  }
  return out;
}

function localeNames(label, locales) {
  const names = {};
  for (const { code, catalogue } of locales) {
    const translated = catalogue?.[label];
    names[code] = typeof translated === 'string' && translated.trim() ? translated : label;
  }
  return names;
}

/**
 * Range une couche et sa fiche en une entrée d'index.
 *
 * @param {{id: string, label: string, theme?: string|null, country?: string|null,
 *   area?: string|null, licence?: string|null, provider?: string|null, unit?: string|null,
 *   fields?: string[]|null, points?: number|null, readAt?: number|null}} layer
 * @param {object|null} fiche la fiche de qualification, si elle existe
 * @param {{code: string, catalogue: object}[]} locales
 */
/**
 * La fraîcheur est un jour, pas un instant : la fiche n'affiche qu'une date.
 *
 * Le jour est celui de la lecture en UTC, écrit sans fuseau (minuit local),
 * pour qu'un lecteur à l'ouest de Greenwich ne lise pas la veille. Un instant
 * gardé tel quel reculait d'un jour dès que le navigateur était en UTC−5.
 */
function jourDeLecture(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${date.toISOString().slice(0, 10)}T00:00:00`;
}

export function indexLayer(layer, fiche, locales) {
  const points =
    Number.isFinite(layer.points) && layer.points > 0 ? Number(layer.points) : null;
  // Une couche à fiches (liste de sanctions, registre) ne pose aucun point :
  // ses lignes sont la donnée, et elle compte comme une couche servie.
  const records =
    Number.isFinite(layer.records) && layer.records > 0 ? Number(layer.records) : null;
  // Une couche de champ n'a pas de points : c'est le champ qui est la donnée.
  const fieldForm = fiche?.forme === 'champ-vecteurs';
  const available = fieldForm || points !== null || records !== null;
  const label = String(layer.label || layer.id);
  const variables = new Set();
  if (fiche) for (const word of words(fiche.mesure)) variables.add(word);
  if (layer.unit) for (const word of words(layer.unit, 4)) variables.add(word);
  for (const field of layer.fields || []) variables.add(String(field).toLowerCase());

  const fraicheur = fiche?.fraicheur
    ? { type: fiche.fraicheur.type, valeur: jourDeLecture(fiche.fraicheur.valeur) }
    : layer.readAt
      ? { type: 'date', valeur: jourDeLecture(layer.readAt) }
      : null;

  return {
    id: layer.id,
    noms: localeNames(label, locales),
    // Ce que la couche mesure : la phrase de la fiche, sinon rien à dire.
    mesure: fiche?.mesure || null,
    theme: layer.theme || null,
    // L'indicateur de l'atlas qui porte cette source, s'il y en a un.
    indicateur: layer.indicateur || null,
    // La source qui publie : le portail, le jeu de données ou le fournisseur.
    source: layer.source || null,
    couverture: fiche?.couverture || layer.area || null,
    pays: layer.country || null,
    // Le nom du pays, dans la langue du site : la recherche le lit aussi.
    paysNom: layer.countryName || null,
    variables: [...variables].sort(),
    periode: fiche?.periode || null,
    cadence: fiche?.cadence || null,
    licence: fiche?.licence || layer.licence || null,
    donnees: {
      disponible: available,
      points,
      records,
      unite: layer.unit || null,
      // Une couche servie en maille le dit : le compte est le total réel, le
      // dessin est une cellule par carré de ce pas (en degrés).
      ...(Number(layer.maille) > 0 ? { maille: Number(layer.maille) } : {}),
    },
    // La forme de la donnée, quand une fiche la fixe : point, surface, champ.
    formes: fiche ? [fiche.forme] : [],
    // Le point dérivé : une source sans coordonnée posée au centre publié.
    pointDerive: layer.pointDerive || null,
    // Les limites : ce que la couche ne dit pas, et ce qu'il faudrait pour le dire.
    limites: fiche?.impossible
      ? fiche.impossible.map(({ quoi, faudrait }) => ({ quoi, faudrait }))
      : [],
    // Pourquoi la couche ne dessine rien : un accès fermé a sa raison écrite.
    acces: layer.acces || null,
    raison: layer.raison || null,
    // Le lecteur : une entrée du registre des flux, une source de l'atlas, rien.
    lecteur: layer.lecteur || null,
    rendus: fiche ? fiche.rendus.map((rendu) => ({ ...rendu })) : [],
    fraicheur,
    qualification: fiche ? fiche.statut : null,
  };
}

/**
 * L'index complet : en-tête, compteurs et couches triées par identifiant.
 *
 * @param {{layers: object[], fiches?: Map<string, object>, locales?: {code: string, catalogue: object}[]}} input
 */
export function buildSearchIndex({ layers, fiches = new Map(), locales = [] }) {
  const rows = layers
    .map((layer) => indexLayer(layer, fiches.get(layer.id) || null, locales))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const avecDonnees = rows.filter((row) => row.donnees.disponible).length;
  return {
    version: 'layer-search/1',
    locales: SEARCH_LOCALES.filter(
      (code) => code === 'en' || locales.some((locale) => locale.code === code),
    ),
    compte: {
      couches: rows.length,
      avecDonnees,
      sansDonnees: rows.length - avecDonnees,
      avecFiche: rows.filter((row) => row.qualification).length,
    },
    layers: rows,
  };
}

/** Le texte exact de l'index, pour comparer avant d'écrire. */
export function searchIndexText(index) {
  return `${JSON.stringify(index, null, 2)}\n`;
}
