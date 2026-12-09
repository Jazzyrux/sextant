/**
 * The real states of `obsidian/execution/05-etat-et-preuves.md`, and nothing
 * else. A capability keeps the state it has; proof moves it, a wish does not.
 */
export const STATES = Object.freeze([
  'idee_a_qualifier',
  'a_qualifier',
  'prete',
  'en_cours',
  'bloquee',
  'a_revoir',
  'terminee',
  'abandonnee',
]);

/** Rights are three separate questions, never one. */
export const RIGHTS = Object.freeze({
  access: ['public', 'restreint', 'inconnu'],
  redistribution: ['établi', 'non établi', 'inconnu'],
  learning: ['établi', 'non établi', 'a_qualifier', 'inconnu'],
});

/** Verdicts the journey can return. `inconnu` is a real answer. */
export const VERDICTS = Object.freeze([
  'lie',
  'non-lie',
  'inconnu',
  'navire-inconnu',
  'hors-domaine',
  'compte',
  'constat',
]);

export const DOMAIN = Object.freeze({
  id: 'nautique-australie',
  // i18n-ignore: page française autonome du parcours W01
  title: 'Nautique — Australie (pays #6)',
  handles: [
    'Identifier une épave ou un navire dans les eaux australiennes, à partir des données ouvertes déjà servies par /api/shipwrecks.',
    'Dire si un lien avec une société australienne enregistrée est établi, et par quelle preuve.',
    'Dire « inconnu » quand la donnée manque, et nommer ce qu’il faudrait pour la connaître.',
    'Répondre sur la position enregistrée d’une épave.',
    'Refuser une question hors du périmètre, sans la présenter comme validée.',
  ],
  rejects: [
    'Les sociétés australiennes réelles : le dossier chain/AU documente le registre, mais le jeu de données ASIC n’est pas installé dans cette instance.',
    'La propriété actuelle d’un navire, sa cargaison, son assurance, ses litiges.',
    'L’histoire du navire : construction, découverte, renflouement, équipage.',
    'Les navires hors des eaux australiennes.',
    'La météo, les vols, les marchés financiers, la population, la cuisine.',
  ],
  limits: [
    'Le moteur lit des tournures déterministes : un nom de navire, le lien de registre, la position, un comptage de l’extrait, une date, une origine, une correction. Une question libre sans nom de navire n’est pas comprise.',
    'Le refus est lexical : un sujet non prévu qui nomme un navire peut passer pour une question du domaine. La réponse le dit quand elle ne répond pas à la question posée.',
    'Les ACN affichés sont fictifs. Seul leur contrôle mod 10 est réel : aucun lien réel navire-société n’est prouvé.',
    'L’historique porte sur deux versions datées de la même origine, pas sur une chronologie complète. Une copie n’est pas une confirmation indépendante.',
  ],
});
