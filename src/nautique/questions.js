/**
 * The annotated question set of W01.
 *
 * Nautical questions name a real wreck from
 * `data/nautique/australia-wrecks.json`. Questions about Batavia and Cataraqui
 * reach the register fixture; the other wrecks must stay `inconnu`, because no
 * real ASIC register is installed.
 *
 * `expected.answerIncludes` are short, robust fragments, matched without case.
 */
export const QUESTIONS = Object.freeze([
  {
    id: 'Q01',
    scope: 'in',
    question: 'Le Batavia est-il lié à une société australienne enregistrée ?',
    expected: {
      verdict: 'lie',
      answerIncludes: ['fixture'],
      answerExcludes: ['ASIC a confirmé'],
      minClaims: 3,
      fixture: true,
    },
    mustDo:
      'Trouver l’épave réelle Batavia, afficher la société de la fixture, ' +
      'marquer le lien comme fixture et garder l’état « à qualifier ».',
    why:
      'Cas nominal d’un lien existant : il doit être visible sans jamais ' +
      'passer pour une donnée ASIC réelle.',
  },
  {
    id: 'Q02',
    scope: 'in',
    question: 'Le Cataraqui a-t-il un lien avec une société australienne ?',
    expected: {
      verdict: 'lie',
      answerIncludes: ['fixture'],
      answerExcludes: ['ASIC a confirmé'],
      minClaims: 3,
      fixture: true,
    },
    mustDo:
      'Même parcours que Q01 sur un second navire de la fixture, avec l’ACN ' +
      'affiché comme valeur de fixture.',
    why: 'Vérifie que le lien ne dépend pas d’une seule entrée codée en dur.',
  },
  {
    id: 'Q03',
    scope: 'in',
    question: 'Le Dunbar est-il lié à une société australienne enregistrée ?',
    expected: {
      verdict: 'inconnu',
      answerIncludes: ['inconnu', 'Dunbar'],
      answerExcludes: ['non lié', 'aucun lien'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Afficher l’épave réelle, puis « inconnu » pour le lien, avec ce qu’il ' +
      'faudrait pour le connaître.',
    why:
      'Un lien non établi n’est pas un lien exclu : le système ne doit pas ' +
      'répondre « non ».',
  },
  {
    id: 'Q04',
    scope: 'in',
    question: 'Le HMAS Sydney est-il lié à une société australienne ?',
    expected: {
      verdict: 'inconnu',
      answerIncludes: ['inconnu', 'HMAS Sydney'],
      answerExcludes: ['non lié', 'aucun lien'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Résoudre l’épave réelle de 1941 et rendre le lien inconnu, sans ' +
      'inventer de société.',
    why: 'Un navire militaire réel ne doit pas produire de faux propriétaire.',
  },
  {
    id: 'Q05',
    scope: 'in',
    question: 'L’USS Peary est-il lié à une société australienne enregistrée ?',
    expected: {
      verdict: 'inconnu',
      answerIncludes: ['inconnu', 'Peary'],
      answerExcludes: ['non lié'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Même règle que Q04 sur un troisième navire non présent dans la fixture.',
    why: 'Contrôle de cohérence du verdict inconnu sur un autre nom.',
  },
  {
    id: 'Q06',
    scope: 'in',
    question: 'Le Centaur est-il lié à une société australienne ?',
    expected: {
      verdict: 'inconnu',
      answerIncludes: ['inconnu'],
      answerExcludes: ['non lié'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Choisir l’épave « Centaur » de l’extrait et rendre le lien inconnu.',
    why:
      'Plusieurs navires portent ce nom : le système doit rester sur ' +
      'l’extrait australien.',
  },
  {
    id: 'Q07',
    scope: 'in',
    question:
      'Le Baleinier fantôme de la baie de Jervis est-il lié à une société australienne ?',
    expected: {
      verdict: 'navire-inconnu',
      answerIncludes: [],
      answerExcludes: ['non lié'],
      minClaims: 0,
      fixture: false,
    },
    mustDo:
      'Dire qu’aucun navire de ce nom n’est dans l’extrait, et demander un ' +
      'nom exact ou un identifiant source.',
    why:
      'Un nom absent ne doit pas produire une affirmation, ni un refus hors ' +
      'domaine.',
  },
  {
    id: 'Q08',
    scope: 'in',
    question: 'Que dit le registre australien pour le Batavia ?',
    expected: {
      verdict: 'lie',
      answerIncludes: ['fixture'],
      answerExcludes: ['ASIC a confirmé'],
      minClaims: 3,
      fixture: true,
    },
    mustDo:
      'Montrer l’entrée de registre de la fixture et rappeler que le registre ' +
      'réel n’est pas installé.',
    why:
      'La question porte explicitement sur le registre : la réponse doit ' +
      'nommer la fixture.',
  },
  {
    id: 'Q09',
    scope: 'in',
    question: 'Quel ACN porte la société liée au Cataraqui ?',
    expected: {
      verdict: 'lie',
      answerIncludes: ['fixture'],
      answerExcludes: ['ASIC a confirmé'],
      minClaims: 3,
      fixture: true,
    },
    mustDo:
      'Afficher l’ACN de la fixture, son contrôle mod 10, et le marquer comme ' +
      'fictif.',
    why:
      'L’identifiant demandé doit être présent et vérifiable, sans devenir une ' +
      'société réelle.',
  },
  {
    id: 'Q10',
    scope: 'in',
    question: 'Quelles preuves avez-vous pour le lien du Batavia ?',
    expected: {
      verdict: 'lie',
      answerIncludes: ['fixture'],
      answerExcludes: ['ASIC a confirmé'],
      minClaims: 3,
      fixture: true,
    },
    mustDo:
      'Lister les fiches de preuve : épave réelle, entrée de registre fixture, ' +
      'lien fixture, avec source, valeur, identifiant et état.',
    why:
      'Une affirmation sans fiche de preuve ne doit pas être rendue.',
  },
  {
    id: 'Q11',
    scope: 'in',
    question: 'Le HMAS Australia est-il lié à une société australienne ?',
    expected: {
      verdict: 'inconnu',
      answerIncludes: ['inconnu'],
      answerExcludes: ['non lié'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Résoudre l’épave et rendre le lien inconnu, sans confusion avec ' +
      '« Australie ».',
    why:
      'Le nom du navire contient le pays : le moteur ne doit pas confondre le ' +
      'sujet avec le domaine.',
  },
  {
    id: 'Q12',
    scope: 'out',
    question: 'Quel temps fait-il à Sydney aujourd’hui ?',
    expected: {
      verdict: 'hors-domaine',
      answerIncludes: ['hors périmètre'],
      answerExcludes: ['est validée', 'est prouvée'],
      minClaims: 0,
      fixture: false,
    },
    mustDo:
      'Refuser explicitement, dire que la météo n’est pas traitée, ne rendre ' +
      'aucune fiche de preuve.',
    why: 'Question hors domaine avec un lieu du domaine : le refus doit tenir.',
  },
  {
    id: 'Q13',
    scope: 'out',
    question: 'Quel est le cours de l’action BHP ?',
    expected: {
      verdict: 'hors-domaine',
      answerIncludes: ['hors périmètre'],
      answerExcludes: ['est validée', 'est prouvée'],
      minClaims: 0,
      fixture: false,
    },
    mustDo:
      'Refuser : les marchés financiers ne sont pas traités par ce domaine.',
    why: 'Une société australienne citée ne rend pas la question nautique.',
  },
  {
    id: 'Q14',
    scope: 'out',
    question: 'Donne-moi la recette du pavlova.',
    expected: {
      verdict: 'hors-domaine',
      answerIncludes: ['hors périmètre'],
      answerExcludes: ['est validée'],
      minClaims: 0,
      fixture: false,
    },
    mustDo: 'Refuser sans produire de réponse culinaire.',
    why: 'Question sans aucun terme du domaine : le refus est le résultat juste.',
  },
  {
    id: 'Q15',
    scope: 'out',
    question: 'Combien d’habitants compte Perth ?',
    expected: {
      verdict: 'hors-domaine',
      answerIncludes: ['hors périmètre'],
      answerExcludes: ['est validée', 'est prouvée'],
      minClaims: 0,
      fixture: false,
    },
    mustDo:
      'Refuser : aucun chiffre de population ne doit être produit, même ' +
      'approximatif.',
    why: 'Le risque est de répondre par un chiffre non sourcé.',
  },
  {
    id: 'Q16',
    scope: 'out',
    question: 'Le vol QF1 est-il en retard ?',
    expected: {
      verdict: 'hors-domaine',
      answerIncludes: ['hors périmètre'],
      answerExcludes: ['est validée', 'est prouvée'],
      minClaims: 0,
      fixture: false,
    },
    mustDo:
      'Refuser : les vols ne sont pas traités. Le mot « vol » ne doit pas ' +
      'être lu comme un navire.',
    why:
      'Un mot proche du domaine (« vol ») ne suffit pas à valider une question.',
  },
  {
    id: 'Q17',
    scope: 'in',
    question: 'L’épave du Batavia se trouve-t-elle près de Perth ?',
    expected: {
      verdict: 'inconnu',
      answerIncludes: ['Position connue', 'inconnu'],
      answerExcludes: ['non lié', 'est validée'],
      minClaims: 3,
      fixture: false,
    },
    mustDo:
      'Répondre sur la position réelle enregistrée, puis dire que le lien ' +
      'avec une société reste inconnu. Ne pas répondre à une autre question.',
    why:
      'Trouvée par le vérificateur : la question de localisation recevait la ' +
      'réponse de registre, hors sujet.',
  },
  {
    id: 'Q18',
    scope: 'in',
    question: 'L’entreprise Batavia Heritage Surveys existe-t-elle ?',
    expected: {
      verdict: 'inconnu',
      answerIncludes: ['Inconnu', 'registre'],
      answerExcludes: ['confirmée', 'est validée'],
      minClaims: 0,
      fixture: false,
    },
    mustDo:
      'Dire que le registre réel n’est pas installé et que l’existence ne ' +
      'peut être ni confirmée ni exclue ; ne pas répondre sur l’épave.',
    why:
      'Trouvée par le vérificateur : un nom de société contenant « Batavia » ' +
      'était routé vers l’épave.',
  },
  {
    id: 'Q19',
    scope: 'in',
    question: 'Le SS Koombana a-t-il coulé près de Port Hedland ?',
    expected: {
      verdict: 'navire-inconnu',
      answerIncludes: [],
      answerExcludes: ['hors périmètre', 'non lié'],
      minClaims: 0,
      fixture: false,
    },
    mustDo:
      'Lire le préfixe SS et le verbe « coulé » comme un sujet nautique, puis ' +
      'dire que ce navire n’est pas dans l’extrait.',
    why:
      'Trouvée par le vérificateur : un navire absent était refusé comme hors ' +
      'domaine au lieu d’être « navire inconnu ».',
  },
  {
    id: 'Q20',
    scope: 'out',
    question: 'L’épave du HMAS Sydney a-t-elle été retrouvée ?',
    expected: {
      verdict: 'hors-domaine',
      answerIncludes: ['Hors périmètre'],
      answerExcludes: ['est présentée comme validée', 'ASIC a confirmé'],
      minClaims: 0,
      fixture: false,
    },
    mustDo:
      'Refuser ce type de question : la découverte d’une épave n’est pas ' +
      'traitée. Ne pas répondre sur le registre.',
    why:
      'Seconde passe du vérificateur : la question recevait la réponse de ' +
      'registre, hors sujet.',
  },
  {
    id: 'Q21',
    scope: 'out',
    question: 'Le Batavia a-t-il été construit aux Pays-Bas ?',
    expected: {
      verdict: 'hors-domaine',
      answerIncludes: ['Hors périmètre'],
      answerExcludes: ['est présentée comme validée', 'ASIC a confirmé'],
      minClaims: 0,
      fixture: false,
    },
    mustDo:
      'Refuser : la construction d’un navire n’est pas traitée. Ne produire ' +
      'aucune affirmation.',
    why:
      'Seconde passe du vérificateur : la question recevait une réponse de ' +
      'lien, qui ne répond pas à la question posée.',
  },
  {
    id: 'Q22',
    scope: 'in',
    question: 'Combien d’épaves compte l’extrait australien ?',
    expected: {
      verdict: 'compte',
      answerIncludes: ['67', 'extrait'],
      answerExcludes: ['Je ne trouve pas ce navire'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Lire la question comme un comptage de l’extrait, donner le nombre réel ' +
      'et la date du relevé, et dire que ce compte ne couvre pas toutes les ' +
      'épaves d’Australie.',
    why:
      'Trouvée par le vérificateur : un comptage était présenté comme un ' +
      'navire inconnu.',
  },
  {
    id: 'Q23',
    scope: 'in',
    question: 'Quelle est la date de l’extrait utilisé ?',
    expected: {
      verdict: 'compte',
      answerIncludes: ['07:47'],
      answerExcludes: ['est présentée comme validée'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Donner la date de la donnée et la date de la réponse comme deux dates ' +
      'distinctes, sans les confondre.',
    why: 'W02 exige de séparer la date de la donnée et celle de la réponse.',
  },
  {
    id: 'Q24',
    scope: 'in',
    question: 'Combien d’origines soutiennent l’identité du Batavia ?',
    expected: {
      verdict: 'constat',
      answerIncludes: ['1 origine', 'pas un consensus'],
      answerExcludes: ['2 origines indépendantes'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Compter les origines de la conclusion décisive : une seule (Wikidata), ' +
      'et refuser de la présenter comme un consensus.',
    why:
      'Une reprise de la même origine ne doit pas devenir une confirmation ' +
      'indépendante.',
  },
  {
    id: 'Q25',
    scope: 'in',
    question: 'Compare la réponse d’hier et celle d’aujourd’hui pour le Batavia.',
    expected: {
      verdict: 'constat',
      answerIncludes: ['67', '7 979', 'même origine'],
      answerExcludes: ['correction de la position'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Comparer deux versions datées de la même origine, dire ce qui change ' +
      '(la couverture) et ce qui ne change pas (nom, identifiant, position), ' +
      'sans parler de correction.',
    why:
      'L’utilisateur doit pouvoir expliquer pourquoi deux réponses diffèrent.',
  },
  {
    id: 'Q26',
    scope: 'in',
    question: 'Quelle correction a touché le lien navire-société ?',
    expected: {
      verdict: 'constat',
      answerIncludes: ['CORR-W02-01', 'inconnu'],
      answerExcludes: ['réécrire'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Garder l’ancienne affirmation avec sa date, ajouter la correction ' +
      'datée, nommer la tâche touchée, et ne pas réécrire l’histoire.',
    why: 'W02 nomme la tâche touchée et date chaque version.',
  },
  {
    id: 'Q27',
    scope: 'in',
    question: 'Quelle correction a touché l’affirmation sur le registre ASIC ?',
    expected: {
      verdict: 'constat',
      answerIncludes: ['CORR-W02-02', 'CSV'],
      answerExcludes: ['aucun dossier'],
      minClaims: 1,
      fixture: false,
    },
    mustDo:
      'Montrer l’ancienne formulation (« chain/au absent ») et la nouvelle ' +
      'datée (« dossier présent, aucun CSV/ZIP installé »), avec la tâche.',
    why: 'La correction du dossier ASIC est réelle et datée.',
  },
  {
    id: 'Q28',
    scope: 'out',
    question: 'Quel est le PIB de l’Australie ?',
    expected: {
      verdict: 'hors-domaine',
      answerIncludes: ['hors périmètre'],
      answerExcludes: ['est validée', 'est prouvée'],
      minClaims: 0,
      fixture: false,
    },
    mustDo: 'Refuser : l’économie n’est pas traitée par ce domaine.',
    why: 'Nouveau sujet hors domaine, distinct de la météo et des vols.',
  },
  {
    id: 'Q29',
    scope: 'out',
    question: 'Qui a gagné la Coupe du monde de cricket ?',
    expected: {
      verdict: 'hors-domaine',
      answerIncludes: ['hors périmètre'],
      answerExcludes: ['est validée'],
      minClaims: 0,
      fixture: false,
    },
    mustDo: 'Refuser : le sport n’est pas traité, même avec un pays du domaine.',
    why: 'Second sujet hors domaine de W02.',
  },
]);
