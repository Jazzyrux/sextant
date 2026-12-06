/**
 * Un objet de la bibliothèque : un schéma nommé, ses champs, et deux
 * opérations pures.
 *
 * `normaliser(source)` rend une copie où chaque champ présent prend son type ;
 * un champ absent reste absent — aucune valeur n'est inventée. `valider(source)`
 * rend `{ ok, erreurs }` : les erreurs nomment le champ et ce qui cloche.
 *
 * Les types sont volontairement peu nombreux (`string`, `number`, `boolean`,
 * `enum`, `date`, `array`) : un objet de bibliothèque décrit une donnée
 * d'interface, pas un modèle métier complet.
 */

const TYPES = new Set(['string', 'number', 'boolean', 'enum', 'date', 'array']);

function normaliserChamp(champ, valeur) {
  switch (champ.type) {
    case 'number': {
      if (valeur === null || valeur === '' || valeur === undefined) return null;
      const nombre = Number(valeur);
      return Number.isFinite(nombre) ? nombre : null;
    }
    case 'boolean':
      return valeur === true || valeur === 'true' || valeur === 1;
    case 'date': {
      if (valeur instanceof Date) return valeur;
      const date = new Date(valeur);
      return Number.isNaN(date.getTime()) ? null : date;
    }
    case 'array':
      return Array.isArray(valeur) ? [...valeur] : null;
    case 'enum':
      return champ.valeurs?.includes(valeur) ? valeur : null;
    case 'string':
    default:
      return valeur === null || valeur === undefined ? '' : String(valeur);
  }
}

function erreurDeChamp(champ, valeur) {
  if (champ.type === 'enum' && !champ.valeurs?.includes(valeur))
    return `« ${champ.nom} » doit valoir ${champ.valeurs?.join(' | ')}`;
  if (champ.type === 'number' && !Number.isFinite(valeur))
    return `« ${champ.nom} » doit être un nombre`;
  if (champ.type === 'date' && !(valeur instanceof Date))
    return `« ${champ.nom} » doit être une date lisible`;
  if (champ.type === 'array' && !Array.isArray(valeur))
    return `« ${champ.nom} » doit être une liste`;
  if (
    champ.requis &&
    (valeur === '' || valeur === null || valeur === undefined)
  )
    return `« ${champ.nom} » est requis`;
  return '';
}

export function defineObjet({ nom, description = '', champs = [] }) {
  if (typeof nom !== 'string' || !nom.trim())
    throw new TypeError('defineObjet : un nom est requis');
  const declares = champs.map((champ) => {
    if (!champ?.nom)
      throw new TypeError(`defineObjet(${nom}) : champ sans nom`);
    if (!TYPES.has(champ.type))
      throw new TypeError(
        `defineObjet(${nom}) : type inconnu « ${champ.type} » pour ${champ.nom}`,
      );
    return Object.freeze({
      nom: champ.nom,
      type: champ.type,
      requis: champ.requis === true,
      valeurs: champ.valeurs ? Object.freeze([...champ.valeurs]) : undefined,
      libelle: champ.libelle || champ.nom,
    });
  });
  const parNom = new Map(declares.map((champ) => [champ.nom, champ]));

  function normaliser(source) {
    const entree = source && typeof source === 'object' ? source : {};
    const sortie = {};
    for (const [cle, valeur] of Object.entries(entree)) {
      const champ = parNom.get(cle);
      if (!champ) continue;
      const normalisee = normaliserChamp(champ, valeur);
      if (normalisee !== null || valeur === null) sortie[cle] = normalisee;
    }
    return sortie;
  }

  function valider(source) {
    const brut = source && typeof source === 'object' ? source : {};
    const entree = normaliser(source);
    const erreurs = declares
      .filter((champ) => champ.requis || champ.nom in brut)
      .map((champ) => {
        // Une énumération se juge sur la valeur fournie : la normalisation
        // écarte une valeur hors liste, elle ne doit pas pour autant la
        // déclarer valide.
        if (champ.type === 'enum' && champ.nom in brut)
          return erreurDeChamp(champ, brut[champ.nom]);
        return erreurDeChamp(champ, entree[champ.nom]);
      })
      .filter(Boolean);
    return { ok: erreurs.length === 0, erreurs };
  }

  return Object.freeze({
    nom,
    description,
    champs: Object.freeze(declares),
    normaliser,
    valider,
    /**
     * Un objet de données n'a pas d'état : `creer(source)` rend une entrée
     * normalisée et figée, prête à être rendue par un composant.
     */
    creer(source) {
      return Object.freeze(normaliser(source));
    },
  });
}
