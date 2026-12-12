/* La forme d'un flux, lue une fois dans ce qu'il renvoie.
 *
 * Aucune supposition sur le lecteur : ce module regarde la charge reçue — un
 * tableau d'objets avec `lat`/`lon`, un GeoJSON, un CSV, des éléments
 * orbitaux, des titres — et en tire la forme, l'échelle et les rendus. Quand la
 * charge ne dit rien, il rend `null` avec un motif précis, jamais « point » par
 * commodité.
 *
 * La lecture elle-même (une requête, bornée, datée) vit dans le service : ici
 * tout est pur, pour qu'un test rejoue la même charge et obtienne la même
 * fiche.
 */

import { RENDER_MODES } from './qualificationDerivation.mjs';

function countMatches(text, pattern) {
  return (text.match(pattern) || []).length;
}

function firstLine(text) {
  return String(text || '').split(/\r?\n/, 1)[0] || '';
}

/** La cadence que la source annonce elle-même, ou rien. */
export function cadenceFrom({ cacheControl, expires, lastModified } = {}) {
  const cache = String(cacheControl || '');
  const maxAge = cache.match(/max-age=(\d+)/i);
  if (maxAge) {
    const seconds = Number(maxAge[1]);
    if (Number.isFinite(seconds) && seconds > 0)
      return `la source annonce un cache de ${seconds} s (Cache-Control) ; le Pipeline l’a lue une fois.`;
  }
  const until = String(expires || '');
  if (until && !Number.isNaN(Date.parse(until)))
    return `la source annonce une expiration au ${until} ; le Pipeline l’a lue une fois.`;
  const modified = String(lastModified || '');
  if (modified && !Number.isNaN(Date.parse(modified)))
    return `la source déclare une dernière modification au ${modified} ; elle n’annonce pas de cadence.`;
  return null;
}

/**
 * La forme que la charge établit.
 *
 * @param {{echantillon: string, contentType?: string|null}} lecture
 * @returns {{forme: string|null, echelle: string|null, objets: number|null,
 *   coordonnees: string|null, motif: string|null, derivees?: boolean}}
 */
export function detectShape(lecture = {}) {
  const text = String(lecture.echantillon || '');
  const type = String(lecture.contentType || '');
  const aucun = (motif) => ({
    forme: null,
    echelle: null,
    objets: null,
    coordonnees: null,
    motif,
  });

  if (!text.trim()) return aucun('la lecture ne rend aucun octet lisible.');

  // GeoJSON : la géométrie est dans la charge.
  if (/"type"\s*:\s*"Feature(Collection)?"/.test(text)) {
    if (/"Polygon"|"MultiPolygon"/.test(text))
      return {
        forme: 'surface',
        echelle: 'ville',
        objets: countMatches(text, /"type"\s*:\s*"Feature"/g) || null,
        coordonnees: 'anneaux de polygones GeoJSON',
        motif: null,
      };
    if (/"LineString"|"MultiLineString"/.test(text))
      return {
        forme: 'ligne',
        echelle: 'ville',
        objets: countMatches(text, /"type"\s*:\s*"Feature"/g) || null,
        coordonnees: 'tracés GeoJSON',
        motif: null,
      };
    if (/"Point"/.test(text))
      return {
        forme: 'point',
        echelle: 'objet',
        objets: countMatches(text, /"type"\s*:\s*"Feature"/g) || null,
        coordonnees: 'points GeoJSON',
        motif: null,
      };
    return aucun('le GeoJSON ne porte aucune géométrie lisible dans l’échantillon.');
  }

  // EONET : les géométries voyagent sous `geometry` ou `geometries`.
  if (/"geometr(y|ies)"\s*:/.test(text)) {
    if (/"Polygon"|"MultiPolygon"/.test(text))
      return {
        forme: 'surface',
        echelle: 'ville',
        objets: countMatches(text, /"geometr(y|ies)"/g),
        coordonnees: 'polygones des événements',
        motif: null,
      };
    return {
      forme: 'point',
      echelle: 'objet',
      objets: countMatches(text, /"geometr(y|ies)"/g),
      coordonnees: 'points des événements',
      motif: null,
    };
  }

  // Flux 511 : la position est sous `geography`.
  if (/"geography"\s*:\s*\{\s*"type"\s*:\s*"Point"/.test(text))
    return {
      forme: 'point',
      echelle: 'objet',
      objets: countMatches(text, /"geography"\s*:/g),
      coordonnees: 'points sous geography',
      motif: null,
    };

  // ADS-B : `ac` porte un objet par aéronef, avec lat/lon.
  if (/"ac"\s*:\s*\[/.test(text))
    return {
      forme: 'point',
      echelle: 'objet',
      objets: countMatches(text, /"hex"\s*:/g),
      coordonnees: 'lat/lon par aéronef',
      motif: null,
    };

  // Éléments orbitaux : la position se calcule, elle n'est pas publiée.
  if (/"OBJECT_NAME"|"EPOCH"\s*:/.test(text))
    return {
      forme: 'serie',
      echelle: 'objet',
      objets: countMatches(text, /"OBJECT_NAME"/g) || null,
      coordonnees: null,
      derivees: true,
      motif:
        'la source publie des éléments orbitaux, pas des coordonnées : la position se calcule à une date, elle n’est pas lue.',
    };

  // OData : des titres, sans géographie.
  if (/"@odata\./.test(text))
    return {
      forme: 'texte',
      echelle: 'monde',
      objets: Number(/"@odata\.count"\s*:\s*(\d+)/.exec(text)?.[1]) || null,
      coordonnees: null,
      motif:
        'le flux ne publie que des titres d’articles : aucune coordonnée et aucun champ de lieu.',
    };

  // CSV : l'en-tête dit les colonnes. Il peut suivre une ligne de préambule
  // (« Report Date: … »), donc on regarde les cinq premières lignes.
  const lines = String(text).split(/\r?\n/, 5);
  const header = lines.find((line) => {
    const cells = line
      .split(',')
      .map((cell) => cell.trim().replace(/^"|"$/g, ''))
      .filter(Boolean);
    return (
      cells.length >= 3 &&
      cells.every((cell) => cell.length <= 60 && !/[.!?](\s|$)/.test(cell)) &&
      !/[{}]/.test(line)
    );
  });
  if (header) {
    const cells = header.split(',').map((cell) => cell.trim());
    const lower = header.toLowerCase();
    const hasLat = /(^|,)latitude(,|$)|(^|,)lat(,|$)|ycoord/.test(lower);
    const hasLon = /(^|,)longitude(,|$)|(^|,)lon(,|$)|xcoord/.test(lower);
    if (hasLat && hasLon)
      return {
        forme: 'point',
        echelle: 'objet',
        objets: countMatches(text, /\n/g) || null,
        coordonnees: 'colonnes latitude/longitude',
        motif: null,
      };
    return {
      forme: 'serie',
      echelle: 'monde',
      objets: countMatches(text, /\n/g) || null,
      coordonnees: null,
      motif:
        'le CSV ne porte ni latitude ni longitude : une ligne par enregistrement, aucune coordonnée et aucun champ de lieu.',
    };
  }

  // XML : un document, sans géographie.
  if (/^\s*</.test(text))
    return {
      forme: 'texte',
      echelle: 'monde',
      objets: null,
      coordonnees: null,
      motif:
        'le flux publie un document XML : aucune coordonnée et aucun champ de lieu.',
    };

  // Tableau JSON avec lat/lon, ou latitude/longitude.
  if (
    /^\s*\[/.test(text) &&
    /"(lat|latitude)"\s*:/.test(text) &&
    /"(lon|lng|longitude)"\s*:/.test(text)
  )
    return {
      forme: 'point',
      echelle: 'objet',
      objets: countMatches(text, /"(lat|latitude)"\s*:/g),
      coordonnees: 'latitude/longitude par objet',
      motif: null,
    };

  if (/^\s*\[/.test(text))
    return {
      forme: 'serie',
      echelle: 'monde',
      objets: countMatches(text, /\{\s*"/g) || null,
      coordonnees: null,
      motif:
        'le tableau ne porte ni lat ni lon : aucune coordonnée et aucun champ de lieu.',
    };

  if (type.startsWith('text/html'))
    return aucun('la source répond une page HTML, pas une donnée : rien à qualifier sans un autre point d’entrée.');

  return aucun('l’échantillon ne dit ni géométrie ni colonnes.');
}

/** Les rendus qu'une forme établie autorise, pris dans le vocabulaire du front. */
export function rendusFor(shape) {
  if (shape.forme === 'point')
    return [
      {
        mode: RENDER_MODES.points,
        ajoute: `La position de chaque objet lue dans le flux (${shape.coordonnees}).`,
        trahit:
          'Un point est une position publiée : il ne dit rien de l’emprise, de la précision du calcul, ni de l’objet entre deux lectures.',
      },
      {
        mode: RENDER_MODES.taille,
        ajoute: 'Une valeur numérique de l’objet, comparable d’un point à l’autre.',
        trahit:
          'La taille est une valeur, pas une surface : un grand point ne dit rien de l’emprise au sol.',
      },
      {
        mode: RENDER_MODES.chaleur,
        ajoute: 'Où les objets se concentrent, d’un coup d’œil.',
        trahit:
          'La densité efface les noms et les valeurs : deux objets proches se lisent comme un seul.',
      },
    ];
  if (shape.forme === 'surface')
    return [
      {
        mode: RENDER_MODES.aires,
        ajoute: `Les zones publiées, dessinées comme telles (${shape.coordonnees}).`,
        trahit:
          'Une zone est celle de la source, pas la zone réelle : sa précision est celle du tracé publié.',
      },
      {
        mode: RENDER_MODES.points,
        ajoute: 'Le centre de chaque zone, pour lire les noms quand la carte est petite.',
        trahit:
          'Le centre n’est pas la zone : une alerte large se lit comme un point unique.',
      },
    ];
  if (shape.forme === 'ligne')
    return [
      {
        mode: RENDER_MODES.points,
        ajoute: 'Un point par tracé, pour retrouver l’objet sur la carte.',
        trahit:
          'Le tracé complet n’est pas dessiné : le point ne dit ni le début ni la fin de la ligne.',
      },
    ];
  if (shape.forme === 'serie' && shape.derivees)
    return [
      {
        mode: RENDER_MODES.points,
        ajoute:
          'La position calculée depuis les éléments publiés, à la date de l’époque du flux.',
        trahit:
          'La position est calculée, pas publiée : elle vaut à l’époque lue, et s’écarte de la réalité pour un objet manœuvré.',
      },
    ];
  return [];
}

/** La fiche d'une source lue, avec sa preuve. */
export function ficheFromReading(entry, { readAt, lecture, cadence } = {}) {
  const shape = detectShape(lecture);
  const rendus = rendusFor(shape);
  const objets = shape.objets === null || shape.objets === undefined ? null : shape.objets;
  const compte =
    objets === null
      ? 'le nombre d’objets n’est pas lisible dans l’échantillon.'
      : `la lecture du ${readAt} en compte ${objets}.`;
  const base = {
    source: entry.id,
    lecture: {
      url: lecture.url,
      luLe: readAt,
      http: lecture.http,
      octets: lecture.octets,
      echantillon: lecture.echantillon,
      contentType: lecture.contentType || null,
      tronque: Boolean(lecture.tronque),
      cadence: cadence || null,
    },
    periode: null,
    couverture: null,
    statut: 'a-revoir',
    aArbitrer: [],
    impossible: [
      {
        quoi: 'L’objet entre deux lectures',
        faudrait:
          'Un historique : le flux ne publie que l’état courant, lu une fois ici.',
      },
    ],
  };

  if (!shape.forme) {
    return {
      ok: true,
      fiche: {
        ...base,
        mesure: `${entry.label} : le flux répond ${lecture.http}, ${compte}`,
        forme: 'a-arbitrer',
        granularite: { echelle: 'a-arbitrer', maille: null },
        periode: 'à arbitrer : la source ne déclare pas de période.',
        cadence: cadence || 'à arbitrer : la source n’annonce pas de cadence.',
        licence: entry.licence || 'à arbitrer : la source ne déclare pas de licence.',
        couverture: 'à arbitrer : la source ne déclare pas d’étendue.',
        fraicheur: { type: 'lu-le', valeur: readAt },
        rendus: [],
        aArbitrer: [
          { champ: 'forme', motif: shape.motif },
          { champ: 'granularite.echelle', motif: shape.motif },
          { champ: 'rendus', motif: shape.motif },
        ],
      },
    };
  }

  if (!rendus.length) {
    const motif = shape.motif || 'la forme lue ne se dessine pas avec les rendus du front.';
    return {
      ok: true,
      fiche: {
        ...base,
        mesure: `${entry.label} : ${compte}`,
        forme: shape.forme,
        granularite: { echelle: shape.echelle, maille: null },
        periode: 'à arbitrer : la source ne déclare pas de période.',
        cadence: cadence || 'à arbitrer : la source n’annonce pas de cadence.',
        licence: entry.licence || 'à arbitrer : la source ne déclare pas de licence.',
        couverture: 'à arbitrer : la source ne déclare pas d’étendue.',
        fraicheur: { type: 'lu-le', valeur: readAt },
        rendus: [],
        aArbitrer: [{ champ: 'rendus', motif }],
      },
    };
  }

  return {
    ok: true,
    fiche: {
      ...base,
      mesure: `${entry.label} : ${shape.coordonnees || 'des objets publiés'}, ${compte}${
        shape.derivees ? ` ${shape.motif}` : ''
      }`,
      forme: shape.forme,
      granularite: { echelle: shape.echelle, maille: null },
      periode: 'à arbitrer : la source ne déclare pas de période.',
      cadence: cadence || 'à arbitrer : la source n’annonce pas de cadence.',
      licence: entry.licence || 'à arbitrer : la source ne déclare pas de licence.',
      couverture: 'à arbitrer : la source ne déclare pas d’étendue.',
      fraicheur: { type: 'lu-le', valeur: readAt },
      rendus,
      statut: 'qualifie',
      aArbitrer: [],
    },
  };
}
