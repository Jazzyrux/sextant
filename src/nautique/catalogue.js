/**
 * Capabilities and limits of the first domain: nautical, anchored on Australia
 * as country #6.
 *
 * A status is the real state of `obsidian/execution/05-etat-et-preuves.md`, not
 * a wish. The demonstrator capabilities are `a_revoir` until the independent
 * verifier and the CI jobs have run on the real base. Reading the real ASIC
 * register is `prete`: the inputs, licence and format are documented in
 * `chain/AU/`, but no dataset is installed and no import code exists.
 */
import { DOMAIN } from './states.js';

export const CAPABILITIES = Object.freeze([
  {
    id: 'question-bornee',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Poser une question bornée en langage naturel',
    status: 'a_revoir',
    proof:
      'src/nautique/engine.js, src/nautique/questions.js ; rejeu ' +
      '`node scripts/replay-questions-nautique.mjs` : 21/21 ; rapport du ' +
      'vérificateur : obsidian/execution/catalogue/rapport-verification-W01.md.',
    limits:
      'Le moteur lit des tournures déterministes (nom de navire, lien, ' +
      'position). Une question libre sans nom de navire n’est pas comprise.',
  },
  {
    id: 'fiche-de-preuve',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Afficher une fiche de preuve par affirmation décisive',
    status: 'a_revoir',
    proof:
      'Contrat dans obsidian/execution/catalogue/contrat-W01.md ; rendu par ' +
      'src/nautique/page.js ; capture ' +
      'obsidian/execution/preuves/W01/parcours-batavia.png ; vérification ' +
      'indépendante en cours.',
    limits:
      'Une affirmation porte sur une donnée réelle (extrait Wikidata ou ' +
      'dossier chain/AU) ou sur la fixture. L’IMO est inconnu : les ' +
      'enregistrements n’en portent pas.',
  },
  {
    id: 'perimetre-refus',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Afficher le périmètre et refuser une question hors domaine',
    status: 'a_revoir',
    proof:
      'Périmètre et limites dans src/nautique/states.js, affichés par ' +
      'src/nautique/page.js ; refus couverts par Q12 à Q16 et Q20 à Q21.',
    limits:
      'Le refus est lexical : un sujet non prévu qui nomme un navire peut ' +
      'passer pour une question du domaine. Cette limite est affichée à ' +
      'l’utilisateur, pas seulement écrite ici.',
  },
  {
    id: 'epave-reelle',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Identifier une épave réelle dans les eaux australiennes',
    status: 'terminee',
    proof:
      'data/nautique/australia-wrecks.json : 67 enregistrements Wikidata, ' +
      'CC0, extrait du 2026-12-09T07:47:19.877Z ; ' +
      '`node scripts/nautique-extract.mjs --check` rend `ok`.',
    limits:
      'Seulement les épaves qui ont un article Wikipédia ; EMODnet ne couvre ' +
      'pas l’Australie.',
  },
  {
    id: 'lien-societe-reelle',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Établir un lien avec une société australienne réelle',
    status: 'idee_a_qualifier',
    proof:
      'Aucune : le jeu ASIC n’est pas installé et aucune logique de ' +
      'rapprochement navire ↔ ACN n’existe.',
    limits:
      'Le lien réel n’est ni établi ni exclu. La fixture ne prouve qu’un ' +
      'affichage.',
  },
  {
    id: 'registre-asic-reel',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Lire le registre ASIC réel (chain/AU, Corporations Act 2001 s 1274)',
    status: 'prete',
    proof:
      'chain/AU/dossier/AU-dossier.md et step3-dossier.json : opérateur ASIC, ' +
      's 1274 lue le 2026-12-09, ACN mod 10, ABN mod 89, jeu ASIC Companies ' +
      'CC BY 3.0 AU (401 762 684 o, 15 colonnes, 4 468 610 lignes).',
    limits:
      'Aucun fichier ASIC n’est présent dans le dépôt ni dans services/hub. ' +
      'Les ACN affichés sont une fixture.',
  },
  {
    id: 'rejeu-questions',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Rejouer le jeu de questions annoté',
    status: 'a_revoir',
    proof:
      'src/nautique/questions.js (21 questions) et ' +
      'scripts/replay-questions-nautique.mjs ; preuve dans ' +
      'obsidian/execution/preuves/W01/replay-questions.json.',
    limits:
      'Le rejeu lit l’extrait daté, pas la route /api/shipwrecks en direct.',
  },
  {
    id: 'trois-droits',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Séparer accès public, redistribution et apprentissage',
    status: 'a_revoir',
    proof:
      'src/nautique/states.js (RIGHTS) ; chaque affirmation porte les trois ' +
      'champs ; le rejeu refuse une valeur dont la redistribution n’est pas ' +
      'établie.',
    limits:
      'Wikidata est CC0, le jeu ASIC est CC BY 3.0 AU, la fixture est ' +
      'interne. Aucune source non redistribuable n’est branchée : le masquage ' +
      'est vérifié par test.',
  },
]);

export const DOMAIN_SUMMARY = Object.freeze({
  id: DOMAIN.id,
  title: DOMAIN.title,
  handles: DOMAIN.handles,
  rejects: DOMAIN.rejects,
  limits: DOMAIN.limits,
});
