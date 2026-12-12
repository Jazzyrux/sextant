/* La fiche machine d'une source, dérivée de ce que la source dit d'elle-même.
 *
 * Aucun modèle, aucune clé, aucune lecture réseau : le catalogue déclare pour
 * chaque source son libellé, son thème, son pays, sa licence, ses colonnes, son
 * accès et, pour l'atlas, la géométrie qu'il convertit. Ce module en tire une
 * fiche du schéma `qualification-fiche/1`.
 *
 * La règle est la même partout : un champ que la déclaration établit est écrit ;
 * un champ qu'elle n'établit pas porte « à arbitrer » et son motif. Rien n'est
 * deviné. Une forme inconnue ne devient jamais « point » par commodité : la
 * fiche passe en `a-revoir`, et `aArbitrer` nomme les champs ouverts.
 *
 * Les rendus sont pris dans `RENDER_KINDS` du front : un mode que le front ne
 * sait pas dessiner n'entre pas dans une fiche.
 */

import { ARBITRATE } from './qualification.mjs';

export { ARBITRATE };

/** Les rendus que le front sait dessiner, dans son vocabulaire. */
export const RENDER_MODES = Object.freeze({
  points: 'Points',
  taille: 'Taille selon une valeur',
  maille: 'Maille 1 km (compte par carré)',
  chaleur: 'Chaleur de densité',
  fleches: 'Flèches',
  particules: 'Particules',
  isolignes: 'Isolignes',
  aires: 'Aires pleines',
});

/** Les colonnes qui disent une adresse, une commune ou un code postal. */
const ADDRESS_FIELDS = Object.freeze([
  'address',
  'adresse',
  'street',
  'rue',
  'postcode',
  'postal',
  'zip',
  'city',
  'commune',
  'ville',
]);

/** Les formats raster : une valeur par maille, par construction. */
const RASTER_FORMATS = Object.freeze([
  'geotiff',
  'tiff',
  'asc',
  'netcdf',
  'nc',
  'hdf',
  'hdf5',
  'grib',
  'grib2',
]);

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function arbitrate(motif) {
  return `à arbitrer : ${motif}`;
}

function fieldsOf(entry) {
  return Array.isArray(entry.fields) ? entry.fields.map(text).filter(Boolean) : [];
}

function hasAddressField(fields) {
  return fields.some((field) => {
    const name = field.toLowerCase();
    return ADDRESS_FIELDS.some((known) => name.includes(known));
  });
}

function numericField(fields) {
  return fields.find((field) => /count|nombre|number|total|value|valeur|capacit|capacity/i.test(field)) || null;
}

/** Le rendu « points », toujours vrai pour une source convertie en points. */
function pointRendus(fields) {
  const rendus = [
    {
      mode: RENDER_MODES.points,
      ajoute: 'La position publiée de chaque objet, une entrée par point.',
      trahit:
        'Un point n’est pas une emprise : la surface réelle de l’objet (bâtiment, parcelle, zone) n’est pas dessinée.',
    },
  ];
  const numeric = numericField(fields);
  if (numeric)
    rendus.push({
      mode: RENDER_MODES.taille,
      ajoute: `La valeur de « ${numeric} », comparable d’un point à l’autre.`,
      trahit:
        'La taille est une valeur, pas une surface : un grand point ne dit rien de l’emprise au sol.',
    });
  rendus.push({
    mode: RENDER_MODES.chaleur,
    ajoute: 'Où les objets se concentrent, d’un coup d’œil.',
    trahit:
      'La densité efface les noms et les valeurs : deux objets proches se lisent comme un seul.',
  });
  return rendus;
}

/**
 * La fiche d'une source de l'atlas : le code convertit chaque géométrie en
 * point (`pointsFromGeojson`, polygone → centroïde), donc la forme est établie.
 */
function atlasSourceFiche(entry, { readAt }) {
  const fields = fieldsOf(entry);
  const country = text(entry.countryLabel) || text(entry.country);
  const area = text(entry.area);
  const echelle = hasAddressField(fields) ? 'adresse' : area ? 'ville' : 'pays';
  const couverture = [area, country].filter(Boolean).join(', ') || 'Monde';
  return {
    source: entry.id,
    mesure: `${entry.label} : ${
      fields.length ? `les champs ${fields.join(', ')}` : 'les objets que la source publie'
    }, une entrée par objet.`,
    forme: 'point',
    granularite: { echelle, maille: null },
    couverture: `${couverture} — l’étendue exacte est celle du jeu publié.`,
    periode: arbitrate('la source ne déclare pas de période dans son catalogue.'),
    cadence: entry.ttlHours
      ? `Relue toutes les ${entry.ttlHours} h par le Pipeline ; la source ne déclare pas sa propre cadence.`
      : arbitrate('la source ne déclare pas de cadence.'),
    licence: text(entry.licence) || arbitrate('la source ne déclare pas de licence.'),
    fraicheur: { type: 'lu-le', valeur: readAt },
    rendus: pointRendus(fields),
    impossible: [
      {
        quoi: 'L’emprise réelle de chaque objet',
        faudrait:
          'Une géométrie publiée : le Pipeline convertit chaque objet en un point, et un polygone devient son centroïde.',
      },
    ],
    statut: 'qualifie',
  };
}

/** La fiche d'un indicateur : il agrège des points de ses jeux membres. */
function indicatorFiche(entry, { readAt }) {
  return {
    source: entry.id,
    mesure: `${entry.label} : un point par entrée des jeux membres, avec son pays, sa source et son niveau administratif.`,
    forme: 'point',
    granularite: { echelle: 'pays', maille: null },
    couverture: 'Monde : les pays couverts par les jeux membres de l’indicateur.',
    periode: arbitrate('chaque jeu membre publie sa propre période.'),
    cadence: arbitrate('chaque jeu membre publie sa propre cadence.'),
    licence: arbitrate('la licence est celle de chaque jeu membre.'),
    fraicheur: { type: 'lu-le', valeur: readAt },
    rendus: [
      {
        mode: RENDER_MODES.points,
        ajoute: 'Un point par entrée, tous jeux membres confondus.',
        trahit:
          'Deux jeux membres peuvent décrire le même objet : le point ne dit pas qu’il est compté deux fois.',
      },
      {
        mode: RENDER_MODES.maille,
        ajoute: 'Où les entrées se concentrent, pays par pays.',
        trahit:
          'La maille ignore la frontière : un carré de bord coupe deux pays et compte leurs entrées ensemble.',
      },
      {
        mode: RENDER_MODES.chaleur,
        ajoute: 'La densité d’entrées, d’un coup d’œil.',
        trahit:
          'La chaleur efface le pays et la source : une tache peut venir d’un seul jeu membre.',
      },
    ],
    impossible: [
      {
        quoi: 'La comparaison directe entre pays',
        faudrait:
          'Un millésime et une définition communs : chaque jeu membre publie les siens.',
      },
    ],
    statut: 'qualifie',
  };
}

/**
 * La fiche d'un flux vivant dont le catalogue ne déclare ni géométrie ni
 * colonnes : la forme reste ouverte, et la fiche le dit.
 */
function feedDraft(entry, { readAt }) {
  const fields = fieldsOf(entry);
  const motif =
    'le catalogue ne déclare ni géométrie ni colonnes pour cette couche ; sa forme se lit dans son lecteur, pas dans sa fiche de catalogue.';
  return {
    source: entry.id,
    mesure: `${entry.label} : ${
      fields.length
        ? `les champs ${fields.join(', ')}`
        : text(entry.unit)
          ? `des valeurs en ${entry.unit}`
          : 'les objets que la source publie'
    }.`,
    forme: ARBITRATE,
    granularite: { echelle: ARBITRATE, maille: null },
    couverture: text(entry.area) || text(entry.countryLabel) || 'Monde',
    periode: arbitrate('la source ne déclare pas de période.'),
    cadence: entry.ttlHours
      ? `Relue toutes les ${entry.ttlHours} h par le Pipeline ; la source ne déclare pas sa propre cadence.`
      : arbitrate('la source ne déclare pas de cadence.'),
    licence: text(entry.licence) || arbitrate('la source ne déclare pas de licence.'),
    fraicheur: { type: 'lu-le', valeur: readAt },
    rendus: [],
    impossible: [
      {
        quoi: 'La forme de la donnée',
        faudrait:
          'Une déclaration de géométrie ou de colonnes dans le catalogue, ou une lecture du flux qui la montre.',
      },
    ],
    aArbitrer: [
      { champ: 'forme', motif },
      { champ: 'granularite.echelle', motif },
      { champ: 'rendus', motif },
    ],
    statut: 'a-revoir',
  };
}

/**
 * La fiche d'une source, ou le motif de son refus.
 *
 * @param {object} entry une entrée de catalogue normalisée
 * @param {{readAt: string}} options la date de lecture, en ISO
 * @returns {{ok: true, fiche: object} | {ok: false, motif: string}}
 */
export function deriveFiche(entry, { readAt } = {}) {
  const id = text(entry?.id);
  if (!id) return { ok: false, motif: 'la source n’a pas d’identifiant.' };
  const when = text(readAt);
  if (!when) return { ok: false, motif: 'la date de lecture manque.' };

  if (entry.access === 'unavailable')
    return {
      ok: false,
      motif:
        text(entry.reason) ||
        'aucun flux public lisible : la source ne publie rien que le Pipeline puisse lire.',
    };

  if (entry.kind === 'atlas-source') return { ok: true, fiche: atlasSourceFiche(entry, { readAt: when }) };
  if (entry.kind === 'indicator') return { ok: true, fiche: indicatorFiche(entry, { readAt: when }) };
  return { ok: true, fiche: feedDraft(entry, { readAt: when }) };
}

/**
 * Le rang d'une source dans la file, et la raison de ce rang.
 *
 * L'ordre suit ce qui peut être fait sans arbitrage : une source dont la
 * géométrie est déclarée passe avant un flux dont la forme reste ouverte, et
 * une source sans flux public ferme la marche.
 */
export function queueRank(entry) {
  if (entry.access === 'unavailable')
    return {
      ordre: 5,
      raison:
        'aucun flux public : la source est refusée avec le motif de sa couche, elle ne bloque pas les autres.',
    };
  if (entry.kind === 'atlas-source')
    return {
      ordre: 1,
      raison:
        'géométrie GeoJSON déclarée et convertie en points : la fiche se dérive sans lecture, donc elle passe avant les flux.',
    };
  if (entry.kind === 'indicator')
    return {
      ordre: 2,
      raison:
        'indicateur agrégé : ses points viennent de ses jeux membres, la fiche se dérive sans lecture.',
    };
  if (entry.access === 'key')
    return {
      ordre: 4,
      raison:
        'flux sous clé : la forme n’est pas déclarée, la fiche attend un arbitrage avant les flux ouverts.',
    };
  return {
    ordre: 3,
    raison:
      'flux vivant sans géométrie déclarée : la fiche se dérive, mais sa forme reste à arbitrer.',
  };
}

function slug(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Un jeu CKAN n'est pas une source : chaque ressource devient sa propre entrée.
 *
 * Une seule famille `ckan` : l'identifiant porte le portail et la ressource, le
 * format et l'URL restent ceux de la ressource. Un jeu sans ressource ne rend
 * rien — il n'y a pas de source à qualifier.
 *
 * @param {object} pkg un jeu CKAN (`package_show` ou `package_search`)
 * @param {{portal: string}} options l'identifiant du portail
 */
export function ckanResourceEntries(pkg, { portal } = {}) {
  const portalId = slug(portal);
  const resources = Array.isArray(pkg?.resources) ? pkg.resources : [];
  const dataset = text(pkg?.name) || text(pkg?.title) || 'jeu';
  const licence = text(pkg?.license_title) || text(pkg?.license_id);
  return resources
    .map((resource) => {
      const url = text(resource?.url);
      const format = text(resource?.format).toUpperCase();
      const name = text(resource?.name) || text(resource?.id) || url;
      if (!url) return null;
      const id = slug(`${portalId}-${dataset}-${name}`).slice(0, 120);
      if (!id) return null;
      const raster = RASTER_FORMATS.includes(format.toLowerCase());
      return {
        id,
        label: `${name} (${format || 'format non déclaré'})`,
        kind: 'ckan-resource',
        theme: 'statistique',
        licence: licence || null,
        provider: portalId,
        dataset,
        datasetUrl: url,
        format: format || null,
        resourceUrl: url,
        access: 'live',
        // Une ressource raster est une grille par construction ; un tableau ou
        // un GeoJSON ne dit pas sa forme.
        forme: raster ? 'grille' : null,
      };
    })
    .filter(Boolean);
}

/** La fiche d'une ressource CKAN : format et URL sont ceux de la ressource. */
export function deriveCkanFiche(entry, { readAt } = {}) {
  const when = text(readAt);
  const format = text(entry.format);
  const raster = RASTER_FORMATS.includes(format.toLowerCase());
  const base = {
    source: entry.id,
    mesure: `${entry.label} : la ressource « ${entry.dataset} » du portail ${entry.provider}, au format ${format || 'non déclaré'}.`,
    couverture: arbitrate('la ressource ne déclare pas son étendue géographique.'),
    periode: arbitrate('la ressource ne déclare pas sa période.'),
    cadence: arbitrate('la ressource ne déclare pas sa cadence.'),
    licence: text(entry.licence) || arbitrate('le jeu ne déclare pas de licence.'),
    fraicheur: { type: 'lu-le', valeur: when },
    statut: 'a-revoir',
    aArbitrer: [],
  };
  if (raster)
    return {
      ok: true,
      fiche: {
        ...base,
        forme: 'grille',
        granularite: { echelle: 'maille', maille: `maille du raster ${format}` },
        rendus: [
          {
            mode: RENDER_MODES.aires,
            ajoute: 'Une couleur par bande de valeur, sur la maille du raster.',
            trahit:
              'La maille du fichier n’est pas celle de l’écran : une valeur par cellule est rééchantillonnée au dessin.',
          },
          {
            mode: RENDER_MODES.isolignes,
            ajoute: 'Les lignes de même valeur, lisibles le long d’un gradient.',
            trahit:
              'Une isoligne lisse le raster et efface les écarts plus petits que la maille.',
          },
        ],
        impossible: [
          {
            quoi: 'La valeur exacte à un point précis',
            faudrait:
              'Une résolution plus fine que la maille du fichier, ou une mesure au sol.',
          },
        ],
        aArbitrer: [
          { champ: 'couverture', motif: 'la ressource ne déclare pas son étendue.' },
          { champ: 'periode', motif: 'la ressource ne déclare pas sa période.' },
          { champ: 'cadence', motif: 'la ressource ne déclare pas sa cadence.' },
        ],
      },
    };
  const motif = `le format ${format || 'déclaré'} ne dit pas si la donnée est un point, une ligne ou une surface.`;
  return {
    ok: true,
    fiche: {
      ...base,
      forme: ARBITRATE,
      granularite: { echelle: ARBITRATE, maille: null },
      rendus: [],
      impossible: [
        {
          quoi: 'La forme de la donnée',
          faudrait:
            'Une lecture de la ressource, ou une déclaration de géométrie dans le jeu CKAN.',
        },
      ],
      aArbitrer: [
        { champ: 'forme', motif },
        { champ: 'granularite.echelle', motif },
        { champ: 'rendus', motif },
      ],
    },
  };
}
