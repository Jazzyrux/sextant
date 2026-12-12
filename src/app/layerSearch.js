/* La recherche des couches, dans l'application.
 *
 * Elle lit l'index produit au build (`data/layers-search.json`) et rien
 * d'autre : aucun appel réseau, aucun accès au registre. Une requête au
 * clavier rend les couches classées par nom, thème, pays, source et variables.
 *
 * Une requête vide ou inconnue ne rend pas la liste alphabétique : elle rend
 * d'abord les couches qui ont des données, les mieux fournies en tête.
 */

/** Le poids de chaque famille de correspondance. Un nom trouvé passe avant un thème. */
const WEIGHTS = Object.freeze({
  nom: 100,
  theme: 40,
  source: 35,
  pays: 30,
  variable: 20,
  couverture: 15,
});

/**
 * Un petit lexique de synonymes : le mot courant du visiteur vers le mot de la
 * fiche. Il ne remplace pas l'index, il l'ouvre — « uranium » trouve la couche
 * des centrales, qui dit « nucléaires ».
 */
const SYNONYMES = Object.freeze({
  uranium: ['nucléaire', 'nucléaires', 'réacteur', 'réacteurs'],
  nucléaire: ['uranium', 'centrale', 'centrales'],
  pétrole: ['pétrolier', 'pétroliers', 'minéraux'],
  pétrolier: ['pétrole'],
  or: ['minéraux', 'minerais'],
  lithium: ['minéraux', 'minerais', 'minéraux critiques'],
  hôpital: ['hôpitaux', 'santé'],
  hopital: ['hôpitaux', 'santé'],
  école: ['écoles', 'scolaire'],
  ecole: ['écoles', 'scolaire'],
  parking: ['parkings', 'stationnement'],
  stationnement: ['parking', 'parkings'],
  bateau: ['navires', 'bateaux', 'maritime'],
  navire: ['navires', 'bateau'],
  avion: ['aéronefs', 'vols'],
  vol: ['vols', 'flight'],
  tremblement: ['séisme', 'séismes', 'earthquake'],
  séisme: ['tremblement', 'séismes'],
  banque: ['banques', 'central banks'],
  base: ['bases', 'militaire'],
});

/** Une chaîne comparable : minuscules, sans accent, espaces réduits. */
export function fold(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function termsOf(query) {
  const folded = fold(query);
  if (!folded) return [];
  const terms = new Set(folded.split(' ').filter(Boolean));
  for (const term of [...terms]) {
    for (const [key, synonyms] of Object.entries(SYNONYMES)) {
      if (fold(key) !== term) continue;
      for (const synonym of synonyms) terms.add(fold(synonym));
    }
  }
  return [...terms];
}

function scoreLayer(layer, terms) {
  let score = 0;
  const names = Object.values(layer.noms || {}).map(fold);
  const theme = fold(layer.theme);
  const source = fold(layer.source);
  const country = `${fold(layer.pays)} ${fold(layer.paysNom)}`.trim();
  const coverage = fold(layer.couverture);
  const variables = (layer.variables || []).map(fold);

  for (const term of terms) {
    if (names.some((name) => name === term)) score += WEIGHTS.nom + 40;
    else if (names.some((name) => name.split(' ').includes(term))) score += WEIGHTS.nom;
    else if (names.some((name) => name.startsWith(term))) score += WEIGHTS.nom - 20;
    else if (names.some((name) => name.includes(term))) score += WEIGHTS.nom - 40;

    if (theme && (theme === term || theme.includes(term))) score += WEIGHTS.theme;
    // « WRI » ou « data.gov.uk » trouvent la couche par la source qui la publie.
    if (source && (source === term || source.includes(term))) score += WEIGHTS.source;
    if (country && (country === term || country.includes(term))) score += WEIGHTS.pays;
    if (coverage.includes(term)) score += WEIGHTS.couverture;
    if (variables.some((variable) => variable.includes(term)))
      score += WEIGHTS.variable;
  }
  return score;
}

/**
 * Pourquoi une couche vide est vide, et ce qui lui manque.
 *
 * Deux causes, jamais mélangées : la source ne publie rien (accès fermé, avec
 * sa raison écrite), ou rien n'a encore été vérifié ni relevé. Une couche vide
 * reste sélectionnable ; cette phrase dit au visiteur ce qu'il attend.
 *
 * @param {object} layer la ligne de l'index
 * @returns {{raison: string, manque: string}}
 */
export function emptyLayerReason(layer) {
  const raison = String(layer?.raison || '').trim();
  if (raison) {
    return {
      raison: `La source ne publie aucun flux : ${raison}`,
      manque:
        'Un flux public, ou un jeu de données daté, pour que le collecteur ait quelque chose à lire.',
    };
  }
  if (!layer?.qualification) {
    return {
      raison:
        'Aucune fiche de qualification n’est écrite : ce que cette couche publie n’est pas vérifié.',
      manque:
        'Une fiche de qualification (mesure, forme, licence, limites), puis un relevé daté de la source.',
    };
  }
  return {
    raison:
      'La fiche est qualifiée, mais aucun relevé n’est enregistré : la source n’a pas encore été lue.',
    manque:
      'Un relevé daté : un passage du collecteur sur la source, avec le nombre d’objets servis.',
  };
}

/** Les couches qui ont des données d'abord, la plus fournie en tête. */
function availableFirst(a, b) {
  const aOk = a.donnees?.disponible ? 1 : 0;
  const bOk = b.donnees?.disponible ? 1 : 0;
  if (aOk !== bOk) return bOk - aOk;
  const aPoints = a.donnees?.points || 0;
  const bPoints = b.donnees?.points || 0;
  if (aPoints !== bPoints) return bPoints - aPoints;
  return 0;
}

/**
 * Construit la recherche sur un index déjà lu.
 *
 * @param {{layers: object[]}} index l'index du build
 */
export function createLayerSearch(index) {
  const layers = Array.isArray(index?.layers) ? index.layers : [];

  /**
   * @param {string} query la frappe au clavier
   * @param {{limit?: number}} options
   * @returns {object[]} les couches classées, chacune avec son état de données
   */
  function search(query, { limit = 20 } = {}) {
    const terms = termsOf(query);
    if (!terms.length) {
      return layers
        .slice()
        .sort((a, b) => availableFirst(a, b) || a.id.localeCompare(b.id))
        .slice(0, limit);
    }
    const scored = layers
      .map((layer) => ({ layer, score: scoreLayer(layer, terms) }))
      .filter((entry) => entry.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          availableFirst(a.layer, b.layer) ||
          a.layer.id.localeCompare(b.layer.id),
      )
      .map((entry) => entry.layer);
    // Une requête inconnue ne rend pas une liste alphabétique : les couches
    // disponibles passent devant, et la frappe se corrige.
    if (!scored.length)
      return layers
        .slice()
        .sort((a, b) => availableFirst(a, b) || a.id.localeCompare(b.id))
        .slice(0, limit);
    return scored.slice(0, limit);
  }

  return { search, size: layers.length };
}
