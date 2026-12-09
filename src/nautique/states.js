// The domain perimeter, the real state vocabulary and the rights.
// Statuses come from `obsidian/execution/05-etat-et-preuves.md` on the real
// `main`: no other spelling is used anywhere in the page.

export const STATES = [
  'idee_a_qualifier',
  'a_qualifier',
  'prete',
  'en_cours',
  'bloquee',
  'a_revoir',
  'terminee',
  'abandonnee',
];

export const STATE_LABELS = {
  idee_a_qualifier: 'idée à qualifier',
  a_qualifier: 'à qualifier',
  prete: 'prête',
  en_cours: 'en cours',
  bloquee: 'bloquée',
  a_revoir: 'à revoir',
  terminee: 'terminée',
  abandonnee: 'abandonnée',
};

export const VERDICTS = ['lie', 'inconnu', 'navire-inconnu', 'hors-domaine'];

/** The three rights are three separate questions, never merged. */
export const RIGHTS = ['access', 'redistribution', 'learning'];

export const DOMAIN = {
  // i18n-ignore: page française autonome du parcours W01
  title: 'Nautique — Australie (pays #6)',
  handles: [
    'Dire si un navire des eaux australiennes est une épave attestée, et par quelle source.',
    'Dire si un lien avec une société australienne enregistrée est établi, et par quelle preuve.',
    'Répondre sur la position enregistrée d’une épave.',
    'Dire « inconnu » quand une source manque, avec ce qu’il faudrait pour la connaître.',
    'Refuser une question hors du périmètre, sans la présenter comme validée.',
  ],
  rejects: [
    'Les sociétés australiennes réelles : le dossier chain/AU documente le registre, mais le jeu de données ASIC n’est pas installé dans cette instance.',
    'La propriété actuelle d’un navire : aucun registre réel n’est installé, la fixture ne prouve rien.',
    'La cargaison, l’assurance, les litiges et l’équipage d’un navire.',
    'L’histoire du navire : construction, découverte, renflouement.',
    'Les navires hors des eaux australiennes.',
    'La météo, les vols, les marchés financiers, la population, la cuisine, le sport.',
  ],
  limits: [
    'Le moteur lit des tournures déterministes (nom de navire, lien de registre, position, propriétaire actuel, compte de sociétés). Une question libre sans nom de navire n’est pas comprise : elle reçoit « navire inconnu », pas une réponse inventée.',
    'Un sujet non prévu qui nomme un navire connu peut passer pour une question du domaine. Le refus est lexical, pas sémantique.',
    'La propriété actuelle et le lien réel restent inconnus : le jeu ASIC n’est pas installé.',
  ],
};
