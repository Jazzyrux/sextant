/**
 * Capabilities and limits of the first domain: nautical, anchored on Australia
 * as country #6.
 *
 * A status is the real state of `obsidian/execution/05-etat-et-preuves.md`, not
 * a wish. A capability is `terminee` only when a dated proof is linked to a
 * commit of `main`. The proof of W01 is the merge commit `40faca6` of
 * 2026-12-09: the `ci` run 48267478589 and the `qa-front` run 48267478614 are
 * green on that commit.
 *
 * Reading the real ASIC register stays `prete`: the inputs, licence and format
 * are documented in `chain/AU/`, but no dataset is installed and no import
 * code exists. The real ship–company link stays `idee_a_qualifier`.
 */
import { DOMAIN } from './states.js';

/** Merge commit of W01 on `main`, checked on 2026-12-09. */
const SHA_W01 = '40faca6f7c722a76e842adbc6bf80c4bbdaea794';
const CI_W01 = 'https://github.com/Jazzyrux/sextant/actions/runs/48267478589';
const QA_W01 = 'https://github.com/Jazzyrux/sextant/actions/runs/48267478614';
const LIEN_W01 = 'https://github.com/Jazzyrux/sextant/pull/30';

export const CAPABILITIES = Object.freeze([
  {
    id: 'question-bornee',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Poser une question bornée en langage naturel',
    status: 'terminee',
    preuve: {
      resume:
        'Rejeu des questions de référence et tests du moteur verts sur la tête fusionnée.',
      date: '2026-12-09',
      sha: SHA_W01,
      lien: LIEN_W01,
    },
    proof:
      'src/nautique/engine.js, src/nautique/questions.js ; `ci` vert sur 40faca6 (' +
      CI_W01 + ') ; `qa-front` vert sur le même commit (' + QA_W01 + ') ; ' +
      'rejeu `node scripts/replay-questions-nautique.mjs` : 29/29 après W02 (21/21 à W01), ' +
      'preuve dans obsidian/execution/preuves/W01/replay-questions.json.',
    limits:
      'Le moteur lit des tournures déterministes (nom de navire, lien, ' +
      'position). Une question libre sans nom de navire n’est pas comprise.',
  },
  {
    id: 'fiche-de-preuve',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Afficher une fiche de preuve par affirmation décisive',
    status: 'terminee',
    preuve: {
      resume:
        'La page affiche une fiche par affirmation. Le build de `ci` et la mesure ' +
        'du front sont verts sur la tête fusionnée.',
      date: '2026-12-09',
      sha: SHA_W01,
      lien: CI_W01,
    },
    proof:
      'Contrat dans obsidian/execution/catalogue/contrat-W01.md ; rendu par ' +
      'src/nautique/page.js ; `ci` vert sur 40faca6 (' + CI_W01 + ') ; ' +
      'vérification indépendante : ' +
      'obsidian/execution/catalogue/rapport-verification-W01.md. La capture ' +
      'PNG du parcours n’est pas dans le dépôt.',
    limits:
      'Une affirmation porte sur une donnée réelle (extrait Wikidata ou ' +
      'dossier chain/AU) ou sur la fixture. L’IMO est inconnu : les ' +
      'enregistrements n’en portent pas.',
  },
  {
    id: 'perimetre-refus',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Afficher le périmètre et refuser une question hors domaine',
    status: 'terminee',
    preuve: {
      resume:
        'Refus hors domaine couverts par le rejeu, et garde-fous du front verts ' +
        'sur la tête fusionnée.',
      date: '2026-12-09',
      sha: SHA_W01,
      lien: QA_W01,
    },
    proof:
      'Périmètre et limites dans src/nautique/states.js, affichés par ' +
      'src/nautique/page.js ; refus couverts par Q12 à Q16 et Q20 à Q21 ; ' +
      '`qa-front` vert sur 40faca6 (' + QA_W01 + ') avec 0/0/0 garde-fou.',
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
    preuve: {
      resume: 'Extrait de 67 enregistrements Wikidata, CC0, daté et relu.',
      date: '2026-12-09',
      sha: SHA_W01,
      lien:
        'https://github.com/Jazzyrux/sextant/blob/' + SHA_W01 +
        '/data/nautique/australia-wrecks.json',
    },
    proof:
      'data/nautique/australia-wrecks.json : 67 enregistrements Wikidata, ' +
      'CC0, extrait du 2026-12-09T07:47:19.877Z ; ' +
      '`node scripts/nautique-extract.mjs --check` rend `ok` ; fichier présent ' +
      'sur 40faca6.',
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
    preuveManquante:
      'Il manque deux preuves : un jeu ASIC installé, et une règle de ' +
      'rapprochement vérifiée sur des cas connus. Les ACN affichés restent une ' +
      'fixture.',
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
    preuveManquante:
      'Il manque le fichier ASIC lui-même (CSV ou ZIP). Aucun n’est présent ' +
      'dans le dépôt ni dans services/hub. Sans lui, aucune ligne du registre ' +
      'n’est lue.',
    limits:
      'Aucun fichier ASIC n’est présent dans le dépôt ni dans services/hub. ' +
      'Les ACN affichés sont une fixture.',
  },
  {
    id: 'rejeu-questions',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Rejouer le jeu de questions annoté',
    status: 'terminee',
    preuve: {
      resume:
        'Rejeu local 29/29 après W02 (21/21 à W01), preuve JSON datée dans le dépôt. Cette preuve ' +
        'est locale : `ci` ne lance pas le rejeu.',
      date: '2026-12-09',
      sha: SHA_W01,
      lien:
        'https://github.com/Jazzyrux/sextant/blob/' + SHA_W01 +
        '/obsidian/execution/preuves/W01/replay-questions.json',
    },
    proof:
      'src/nautique/questions.js (21 questions à W01) et ' +
      'scripts/replay-questions-nautique.mjs ; preuve dans ' +
      'obsidian/execution/preuves/W01/replay-questions.json ; rapport du ' +
      'vérificateur dans obsidian/execution/catalogue/rapport-verification-W01.md.',
    limits:
      'Le rejeu lit l’extrait daté, pas la route /api/shipwrecks en direct. ' +
      'La preuve est locale, pas une étape de `ci`.',
  },
  {
    id: 'trois-droits',
    // i18n-ignore: page française autonome du parcours W01
    label: 'Séparer accès public, redistribution et apprentissage',
    status: 'a_revoir',
    proof:
      'src/nautique/states.js (RIGHTS) ; chaque affirmation porte les trois ' +
      'champs ; le rejeu refuse une valeur dont la redistribution n’est pas ' +
      'établie. Le masquage est vérifié par test, sur 40faca6.',
    preuveManquante:
      'Il manque une source non redistribuable branchée pour prouver le ' +
      'masquage sur une donnée réelle. Seul l’extrait CC0 est prouvé de bout ' +
      'en bout.',
    limits:
      'Wikidata est CC0, le jeu ASIC est CC BY 3.0 AU, la fixture est ' +
      'interne. Aucune source non redistribuable n’est branchée : le masquage ' +
      'est vérifié par test.',
  },
]);

/** Read-only view for the page and the replay: the honest proof state. */
export function proofState() {
  return CAPABILITIES.map((c) => ({
    id: c.id,
    status: c.status,
    preuve: c.preuve ?? null,
    preuveManquante: c.preuveManquante ?? null,
  }));
}
