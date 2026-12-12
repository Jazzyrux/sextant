/* Règles pures de la qualification. Aucune entrée/sortie, aucune horloge.
 *
 * Une fiche dit ce qu'une source publie, ce qu'on peut en dessiner et ce qu'on
 * ne peut pas. L'agent qui remplit écrit le JSON ; ce module le vérifie et
 * refuse tout le reste. Une fiche incomplète n'est jamais acceptée par défaut :
 * chaque manque devient une erreur nommée, avec le champ fautif.
 */

/** Les douze champs obligatoires, dans l'ordre de lecture d'une fiche. */
export const FICHE_FIELDS = Object.freeze([
  'source',
  'mesure',
  'forme',
  'granularite',
  'couverture',
  'periode',
  'cadence',
  'licence',
  'fraicheur',
  'rendus',
  'impossible',
  'aArbitrer',
  'lecture',
  'statut',
]);

/**
 * Le texte exact d'un champ que la machine n'a pas pu établir. Une fiche qui
 * le porte reste une fiche : elle dit ce qu'elle ne sait pas, au lieu de le
 * remplir par une valeur plausible.
 */
export const ARBITRATE = 'a-arbitrer';

/** Les formes qu'une source peut prendre. Une autre valeur est refusée. */
export const SHAPES = Object.freeze([
  'point',
  'ligne',
  'surface',
  'grille',
  'champ-vecteurs',
  'serie',
  'texte',
]);

export const SHAPE_NOTES = Object.freeze({
  point: 'une position par objet (école, borne, station)',
  ligne: 'un tracé (route, canal, câble)',
  surface: 'un polygone (commune, parcelle, zone)',
  grille: 'une valeur par maille (population, altitude, température)',
  'champ-vecteurs': 'une direction et une force par point ou par maille (vent, courant)',
  serie: 'une valeur par date, sans géométrie propre (indice, cours, débit)',
  texte: 'un document à lire (rapport, page de portail, note)',
});

/** Les échelles de granularité. « maille » exige le nom de la maille. */
export const SCALES = Object.freeze([
  'monde',
  'pays',
  'ville',
  'adresse',
  'objet',
  'maille',
]);

/** Les quatre états de la file, et leur libellé lisible. */
export const STATUSES = Object.freeze([
  'a-qualifier',
  'qualifie',
  'a-revoir',
  'refuse',
]);

export const STATUS_LABELS = Object.freeze({
  'a-qualifier': 'à qualifier',
  qualifie: 'qualifié',
  'a-revoir': 'à revoir',
  refuse: 'refusé',
});

/**
 * Les états qu'une personne ou un agent peut poser par l'API.
 * « qualifié » n'en fait pas partie : il ne vient que d'une fiche complète.
 */
export const API_STATUSES = Object.freeze(['a-qualifier', 'a-revoir', 'refuse']);

const SOURCE_ID = /^[a-z0-9][a-z0-9._-]*$/;
const ISO_DATE =
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readText(input, name, errors, { max = 800, label = name, champ = name } = {}) {
  const value = input[name];
  if (typeof value !== 'string' || !value.trim()) {
    errors.push({
      champ,
      message: `« ${label} » manque : une phrase qui dit ce qu'il en est.`,
    });
    return '';
  }
  const text = value.trim();
  if (text.length > max) {
    errors.push({
      champ,
      message: `« ${label} » dépasse ${max} caractères.`,
    });
    return text.slice(0, max);
  }
  return text;
}

function readGranularity(input, errors) {
  const value = input.granularite;
  if (!isPlainObject(value)) {
    errors.push({
      champ: 'granularite',
      message:
        '« granularite » manque : { echelle: pays | ville | adresse | maille, maille: texte ou null }.',
    });
    return { echelle: '', maille: null };
  }
  const echelle = String(value.echelle || '').trim();
  if (!SCALES.includes(echelle) && echelle !== ARBITRATE) {
    errors.push({
      champ: 'granularite.echelle',
      message: `échelle « ${echelle || 'absente'} » inconnue : ${SCALES.join(', ')}.`,
    });
  }
  const maille =
    value.maille === null || value.maille === undefined
      ? null
      : String(value.maille).trim();
  if (echelle === ARBITRATE && maille) {
    errors.push({
      champ: 'granularite.maille',
      message: `« maille » ne vaut pas pour une échelle « ${ARBITRATE} ».`,
    });
  }
  if (echelle === 'maille' && !maille) {
    errors.push({
      champ: 'granularite.maille',
      message:
        'une maille doit être nommée (par exemple « IRIS », « commune », « carré 1 km »).',
    });
  }
  if (echelle !== 'maille' && echelle !== ARBITRATE && maille) {
    errors.push({
      champ: 'granularite.maille',
      message: `« maille » ne vaut que pour l'échelle « maille », pas pour « ${echelle} ».`,
    });
  }
  return { echelle, maille };
}

function readFreshness(input, errors) {
  const value = input.fraicheur;
  if (!isPlainObject(value)) {
    errors.push({
      champ: 'fraicheur',
      message:
        '« fraicheur » manque : { type: date | lu-le, valeur: ISO }. « lu-le » dit que la source ne publie aucune date.',
    });
    return { type: '', valeur: '' };
  }
  const type = String(value.type || '').trim();
  if (!['date', 'lu-le'].includes(type)) {
    errors.push({
      champ: 'fraicheur.type',
      message: `type « ${type || 'absent'} » inconnu : date ou lu-le.`,
    });
  }
  const raw = String(value.valeur || '').trim();
  if (!ISO_DATE.test(raw) || Number.isNaN(Date.parse(raw))) {
    errors.push({
      champ: 'fraicheur.valeur',
      message: 'la date doit être en ISO 8601, par exemple 2026-12-12 ou 2026-12-12T09:30:00Z.',
    });
  }
  return { type, valeur: raw };
}

function readRenderings(input, errors, { ouvert = false } = {}) {
  const list = input.rendus;
  if (!Array.isArray(list)) {
    errors.push({
      champ: 'rendus',
      message:
        '« rendus » manque : une liste, vide seulement quand « aArbitrer » nomme le champ.',
    });
    return [];
  }
  if (!list.length && !ouvert) {
    errors.push({
      champ: 'rendus',
      message:
        '« rendus » est vide : au moins un rendu, du plus fidèle au plus approximatif, avec ce qu\'il ajoute et ce qu\'il trahit — ou « aArbitrer » nomme le champ.',
    });
    return [];
  }
  return list.map((item, index) => {
    const champ = `rendus[${index}]`;
    if (!isPlainObject(item)) {
      errors.push({ champ, message: 'un rendu est un objet { mode, ajoute, trahit }.' });
      return { mode: '', ajoute: '', trahit: '' };
    }
    return {
      mode: readText(item, 'mode', errors, {
        label: `${champ}.mode`,
        champ: `${champ}.mode`,
        max: 120,
      }),
      ajoute: readText(item, 'ajoute', errors, {
        label: `${champ}.ajoute`,
        champ: `${champ}.ajoute`,
      }),
      trahit: readText(item, 'trahit', errors, {
        label: `${champ}.trahit`,
        champ: `${champ}.trahit`,
      }),
    };
  });
}

function readImpossible(input, errors) {
  const list = input.impossible;
  if (!Array.isArray(list)) {
    errors.push({
      champ: 'impossible',
      message:
        '« impossible » manque : une liste, vide si tout est représentable, sinon { quoi, faudrait }.',
    });
    return [];
  }
  return list.map((item, index) => {
    const champ = `impossible[${index}]`;
    if (!isPlainObject(item)) {
      errors.push({
        champ,
        message: 'un élément impossible est un objet { quoi, faudrait }.',
      });
      return { quoi: '', faudrait: '' };
    }
    return {
      quoi: readText(item, 'quoi', errors, {
        label: `${champ}.quoi`,
        champ: `${champ}.quoi`,
      }),
      faudrait: readText(item, 'faudrait', errors, {
        label: `${champ}.faudrait`,
        champ: `${champ}.faudrait`,
      }),
    };
  });
}

/**
 * La preuve d'une lecture : l'URL, la date, le code, la taille et un
 * échantillon tronqué. Elle voyage avec la fiche, pour qu'une forme posée se
 * relise sans relire la source.
 */
function readLecture(input, errors) {
  const value = input.lecture;
  if (value === undefined || value === null) return null;
  if (!isPlainObject(value)) {
    errors.push({
      champ: 'lecture',
      message: '« lecture » est un objet { url, luLe, http, octets, echantillon }.',
    });
    return null;
  }
  const url = readText(value, 'url', errors, { label: 'lecture.url', champ: 'lecture.url' });
  const luLe = readText(value, 'luLe', errors, { label: 'lecture.luLe', champ: 'lecture.luLe' });
  if (luLe && (!ISO_DATE.test(luLe) || Number.isNaN(Date.parse(luLe))))
    errors.push({
      champ: 'lecture.luLe',
      message: 'la date de lecture doit être en ISO 8601.',
    });
  const http = Number(value.http);
  if (!Number.isInteger(http) || http < 0)
    errors.push({
      champ: 'lecture.http',
      message: 'le code HTTP de la lecture doit être un entier.',
    });
  const octets = Number(value.octets);
  if (!Number.isFinite(octets) || octets < 0)
    errors.push({
      champ: 'lecture.octets',
      message: 'la taille lue doit être un nombre d’octets.',
    });
  const echantillon = readText(value, 'echantillon', errors, {
    label: 'lecture.echantillon',
    champ: 'lecture.echantillon',
    max: 2000,
  });
  return {
    url,
    luLe,
    http,
    octets,
    echantillon,
    contentType: String(value.contentType || '').trim() || null,
    tronque: Boolean(value.tronque),
    cadence: String(value.cadence || '').trim() || null,
  };
}

function readArbitration(input, errors) {
  const list = input.aArbitrer;
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) {
    errors.push({
      champ: 'aArbitrer',
      message: '« aArbitrer » est une liste de { champ, motif } ; vide quand tout est établi.',
    });
    return [];
  }
  return list.map((item, index) => {
    const champ = `aArbitrer[${index}]`;
    if (!isPlainObject(item)) {
      errors.push({ champ, message: 'un élément aArbitrer est un objet { champ, motif }.' });
      return { champ: '', motif: '' };
    }
    return {
      champ: readText(item, 'champ', errors, {
        label: `${champ}.champ`,
        champ: `${champ}.champ`,
        max: 60,
      }),
      motif: readText(item, 'motif', errors, {
        label: `${champ}.motif`,
        champ: `${champ}.motif`,
      }),
    };
  });
}

/**
 * Vérifie une fiche et rend la fiche normalisée.
 *
 * @param {unknown} input la fiche déposée par l'agent
 * @returns {{ok: true, fiche: object} | {ok: false, errors: {champ: string, message: string}[], message: string}}
 */
export function normaliseFiche(input) {
  const errors = [];
  if (!isPlainObject(input)) {
    return {
      ok: false,
      errors: [{ champ: 'fiche', message: 'une fiche est un objet JSON.' }],
      message: 'La fiche est refusée : ce n’est pas un objet JSON.',
    };
  }

  const source = readText(input, 'source', errors, {
    label: 'source',
    max: 120,
  });
  if (source && !SOURCE_ID.test(source)) {
    errors.push({
      champ: 'source',
      message:
        'l’identifiant de la source s’écrit en minuscules, chiffres, point, tiret ou souligné (par exemple « trafford-schools »).',
    });
  }

  const forme = readText(input, 'forme', errors, { label: 'forme', max: 40 });
  if (forme && !SHAPES.includes(forme) && forme !== ARBITRATE) {
    errors.push({
      champ: 'forme',
      message: `forme « ${forme} » inconnue : ${SHAPES.join(', ')} ou ${ARBITRATE}.`,
    });
  }

  const statut = readText(input, 'statut', errors, { label: 'statut', max: 40 });
  if (statut && !STATUSES.includes(statut)) {
    errors.push({
      champ: 'statut',
      message: `statut « ${statut} » inconnu : ${STATUSES.join(', ')}.`,
    });
  }

  const aArbitrer = readArbitration(input, errors);
  const ouverts = new Set(aArbitrer.map((item) => item.champ));
  const fiche = {
    source,
    mesure: readText(input, 'mesure', errors, { label: 'mesure' }),
    forme,
    granularite: readGranularity(input, errors),
    couverture: readText(input, 'couverture', errors, { label: 'couverture' }),
    periode: readText(input, 'periode', errors, { label: 'periode' }),
    cadence: readText(input, 'cadence', errors, { label: 'cadence' }),
    licence: readText(input, 'licence', errors, { label: 'licence' }),
    fraicheur: readFreshness(input, errors),
    rendus: readRenderings(input, errors, { ouvert: ouverts.has('rendus') }),
    impossible: readImpossible(input, errors),
    aArbitrer,
    lecture: readLecture(input, errors),
    statut,
  };

  // Une fiche qui laisse un champ structuré ouvert n'est pas qualifiée : elle
  // attend un arbitrage, et le dit.
  const ouvert =
    fiche.forme === ARBITRATE ||
    fiche.granularite.echelle === ARBITRATE ||
    fiche.rendus.length === 0;
  if (ouvert && fiche.statut === 'qualifie') {
    errors.push({
      champ: 'statut',
      message: `une fiche avec un champ « ${ARBITRATE} » reste « a-revoir » : elle n’est pas qualifiée.`,
    });
  }
  if (ouvert && !aArbitrer.length) {
    errors.push({
      champ: 'aArbitrer',
      message: `« aArbitrer » manque : il nomme le champ laissé « ${ARBITRATE} ».`,
    });
  }

  if (errors.length) {
    const champs = [...new Set(errors.map((error) => error.champ))];
    return {
      ok: false,
      errors,
      message: `La fiche est refusée : ${errors.length} champ(s) invalide(s) — ${champs.join(', ')}.`,
    };
  }
  return { ok: true, fiche };
}

/** L'état suivant, ou le motif du refus. « qualifié » n'est pas posable à la main. */
export function checkStatusChange(next) {
  const statut = String(next || '').trim();
  if (!STATUSES.includes(statut))
    return {
      ok: false,
      message: `statut « ${statut || 'absent'} » inconnu : ${STATUSES.join(', ')}.`,
    };
  if (statut === 'qualifie')
    return {
      ok: false,
      message:
        '« qualifié » ne se pose pas à la main : il vient d’une fiche complète acceptée par le schéma.',
    };
  return { ok: true, statut };
}

/**
 * Le contrat d'entrée de l'IA : une source à la fois, et des sous-tâches quand
 * une source est trop grosse pour une seule fiche.
 *
 * @param {{source: string, parties?: unknown[], maxPartiesParTache?: number}} input
 */
export function buildQualificationTask({
  source,
  parties = [],
  maxPartiesParTache = 4,
} = {}) {
  if (Array.isArray(source))
    return {
      ok: false,
      message: 'une seule source par tâche : découpez la liste en tâches.',
    };
  const id = String(source || '').trim();
  if (!id || !SOURCE_ID.test(id))
    return { ok: false, message: 'une tâche demande un identifiant de source valide.' };

  if (!Array.isArray(parties))
    return { ok: false, message: '« parties » est une liste.' };

  const labels = parties
    .map((partie) =>
      isPlainObject(partie) ? partie.id || partie.nom || partie.label : partie,
    )
    .map((label) => String(label || '').trim())
    .filter(Boolean);

  const size = Math.max(1, Math.min(Number(maxPartiesParTache) || 4, 20));
  const groupes = labels.length
    ? Array.from({ length: Math.ceil(labels.length / size) }, (_, index) =>
        labels.slice(index * size, index * size + size),
      )
    : [null];

  return {
    ok: true,
    task: {
      schema: 'qualification-task/1',
      source: id,
      consigne:
        'Une fiche par source. Remplissez les douze champs du schéma, déposez la fiche avec POST /api/pipeline/qualification/fiches ; la machine vérifie.',
      taches: groupes.map((groupe, index) => ({
        id: `${id}#${index + 1}`,
        source: id,
        parties: groupe,
        consigne: groupe
          ? `Qualifiez ces parties de ${id} : ${groupe.join(', ')}.`
          : `Qualifiez la source ${id} en entier.`,
      })),
    },
  };
}

/** Le schéma tel qu'il est présenté à l'agent, avec un exemple minimal. */
export function describeSchema() {
  return {
    version: 'qualification-fiche/1',
    uneFicheParSource: true,
    champs: [
      { nom: 'source', type: 'texte', note: 'identifiant de la source, celui de la file' },
      { nom: 'mesure', type: 'texte', note: 'ce que la source mesure' },
      { nom: 'forme', type: 'texte', valeurs: [...SHAPES] },
      {
        nom: 'granularite',
        type: 'objet',
        note: '{ echelle: pays | ville | adresse | maille, maille } ; maille nomme la maille',
      },
      { nom: 'couverture', type: 'texte', note: 'étendue géographique réelle' },
      { nom: 'periode', type: 'texte', note: 'période couverte' },
      { nom: 'cadence', type: 'texte', note: 'cadence de mise à jour' },
      { nom: 'licence', type: 'texte', note: 'licence de réutilisation' },
      {
        nom: 'fraicheur',
        type: 'objet',
        note: '{ type: date | lu-le, valeur: ISO } ; « lu-le » quand la source ne publie pas de date',
      },
      {
        nom: 'rendus',
        type: 'liste',
        note: 'du plus fidèle au plus approximatif ; chaque rendu { mode, ajoute, trahit }',
      },
      {
        nom: 'impossible',
        type: 'liste',
        note: 'chaque limite { quoi, faudrait } ; liste vide si tout est représentable',
      },
      {
        nom: 'aArbitrer',
        type: 'liste',
        note: `chaque champ que la machine n’a pas établi { champ, motif } ; vide quand tout est établi. Une fiche qui porte « ${ARBITRATE} » reste « a-revoir »`,
      },
      {
        nom: 'lecture',
        type: 'objet',
        note: 'la preuve d’une lecture unique { url, luLe, http, octets, echantillon, contentType, tronque, cadence }',
      },
      { nom: 'statut', type: 'texte', valeurs: [...STATUSES] },
    ],
    formes: SHAPES.map((id) => ({ id, note: SHAPE_NOTES[id] })),
    echelles: [...SCALES],
    statuts: STATUSES.map((id) => ({ id, libelle: STATUS_LABELS[id] })),
    ordreRendus: 'du plus fidèle au plus approximatif',
    exemple: {
      source: 'trafford-schools',
      mesure: 'Écoles et collèges de Trafford, avec leur type et leur capacité.',
      forme: 'point',
      granularite: { echelle: 'adresse', maille: null },
      couverture: 'Trafford, Grand Manchester (GB).',
      periode: 'Non publiée.',
      cadence: 'Non déclarée.',
      licence: 'OGL v3.0',
      fraicheur: { type: 'lu-le', valeur: '2026-12-12T00:00:00Z' },
      rendus: [
        { mode: 'points', ajoute: 'La position publiée.', trahit: 'Rien de la surface desservie.' },
      ],
      impossible: [
        { quoi: 'L’effectif réel.', faudrait: 'Un jeu avec les effectifs par établissement.' },
      ],
      statut: 'qualifie',
    },
  };
}
