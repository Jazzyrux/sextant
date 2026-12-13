/**
 * Les lignes du panneau Sources : une seule liste, le catalogue fait autorité.
 *
 * Le registre des flux (`worldFeeds/catalogue.json`) donne les couches et les
 * flux. L'état live du panneau d'origine devient une colonne calculée ici :
 * `live`, `muet`, `jamais lu`, `fermée`. Aucune valeur n'est inventée : sans
 * relevé mesuré, l'état est « jamais lu », pas « live ».
 */

// Le marqueur, pas le moteur : la page `/sources/` n'affiche pas de traduction,
// et importer `i18n/index.js` traînait les douze catalogues de langue (3,8 Mo)
// dans son paquet. `msg` ne fait que marquer le texte pour `npm run i18n`.
import { msg } from '../../../i18n/marker.js';

/** Les quatre états lisibles, dans l'ordre où le filtre les propose. */
export const ETATS = Object.freeze([
  Object.freeze({ id: 'live', label: msg('live') }),
  Object.freeze({ id: 'muet', label: msg('muet') }),
  Object.freeze({ id: 'jamais-lu', label: msg('jamais lu') }),
  Object.freeze({ id: 'fermee', label: msg('fermée') }),
]);

/** Le libellé d'un état, par son identifiant : un seul endroit le porte. */
const LIBELLES = Object.fromEntries(ETATS.map((etat) => [etat.id, etat.label]));

const ok = (entry) => {
  const probe = entry?.probe || null;
  if (!probe) return null;
  if (probe.ok === false) return false;
  if (Number.isFinite(probe.http)) return probe.http >= 200 && probe.http < 300;
  return probe.ok === true ? true : null;
};

/**
 * L'état d'une entrée, avec sa raison.
 *
 * `fermée` : la source demande une clé ou n'a aucun flux public.
 * `jamais lu` : lisible, mais aucun relevé mesuré.
 * `muet` : le dernier relevé a échoué.
 * `live` : le dernier relevé a répondu.
 */
export function etatDe(entry = {}) {
  const access = String(entry.access || '');
  if (access === 'key')
    return {
      id: 'fermee',
      label: LIBELLES.fermee,
      raison: entry.reason || 'clé requise',
    };
  if (access === 'unavailable')
    return {
      id: 'fermee',
      label: LIBELLES.fermee,
      raison: entry.reason || 'aucun flux public',
    };
  const measured = ok(entry);
  if (measured === null)
    return {
      id: 'jamais-lu',
      label: LIBELLES['jamais-lu'],
      raison: entry.reason || 'aucun relevé mesuré',
    };
  if (measured)
    return { id: 'live', label: LIBELLES.live, raison: entry.reason || '' };
  const http = entry.probe?.http;
  return {
    id: 'muet',
    label: LIBELLES.muet,
    raison:
      entry.probe?.error ||
      entry.reason ||
      (Number.isFinite(http) ? `dernier relevé : HTTP ${http}` : 'dernier relevé en échec'),
  };
}

/** La fraîcheur d'une ligne : la date de la mesure, jamais la date du jour. */
export function fraicheurDe(entry = {}, measuredAt = null) {
  const at = entry.probe?.at || entry.lastRead || measuredAt;
  return at ? String(at) : null;
}

/**
 * Construit la liste unique : couches puis flux du catalogue, dans cet ordre.
 *
 * Chaque ligne garde l'entrée complète (`entry`) pour la fiche de détail : rien
 * de ce que les deux anciens panneaux montraient n'est recopié ni perdu.
 */
/**
 * Les sources du registre live (`src/live/registry.mjs`), dans la même liste.
 *
 * Le panneau d'origine les montrait dans un onglet séparé ; elles entrent ici
 * comme n'importe quelle ligne, avec leur famille, leur état et leur protocole.
 * Aucune n'est perdue : leurs champs propres restent dans `entry`.
 */
export function lignesDuRegistre(sources = [], auditDate = null) {
  return sources.map((source) => {
    const etat = etatDe({ ...source, access: source.needsKey ? 'key' : 'live' });
    return Object.freeze({
      id: String(source.id || ''),
      kind: 'source',
      nom: String(source.name || source.id || 'sans nom'),
      famille: String(source.family || 'sans famille'),
      fournisseur: String(source.adapter || source.protocol || ''),
      licence: String(source.license || ''),
      acces: source.needsKey ? 'key' : 'live',
      source: String(source.url || ''),
      etat: etat.id,
      etatLabel: etat.label,
      // La phrase du registre dit quoi faire quand la source est muette : elle
      // ne contredit pas un état mesuré vivant.
      raison:
        etat.id === 'muet' || etat.id === 'fermee'
          ? source.logic || etat.raison
          : '',
      fraicheur: source.probe?.at || auditDate || null,
      entry: source,
    });
  });
}

export function lignesDe(catalogue = {}, registre = [], auditDate = null) {
  const measuredAt = catalogue?.summary?.measuredAt || null;
  const of = (entry) => {
    const etat = etatDe(entry);
    return Object.freeze({
      id: String(entry.id || ''),
      kind: entry.kind === 'feed' ? 'flux' : 'couche',
      nom: String(entry.label || entry.id || 'sans nom'),
      famille: String(entry.category || 'sans famille'),
      fournisseur: String(entry.provider || ''),
      licence: String(entry.license || ''),
      acces: String(entry.access || ''),
      source: String(entry.sourceUrl || ''),
      etat: etat.id,
      etatLabel: etat.label,
      raison: etat.raison,
      fraicheur: fraicheurDe(entry, measuredAt),
      entry,
    });
  };
  return [
    ...(catalogue?.layers || []).map(of),
    ...(catalogue?.feeds || []).map(of),
    ...lignesDuRegistre(registre, auditDate),
  ];
}

/** Les familles présentes, triées : la liste du filtre. */
export function famillesDe(lignes = []) {
  return [...new Set(lignes.map((l) => l.famille).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'fr'),
  );
}

const fold = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Filtre la liste : par état, par famille, par type et par texte.
 * Un filtre vide laisse passer tout le monde.
 */
export function filtrer(lignes = [], { etat = 'tous', famille = 'toutes', type = 'tous', q = '' } = {}) {
  const needle = fold(q);
  return lignes.filter((l) => {
    if (etat !== 'tous' && l.etat !== etat) return false;
    if (famille !== 'toutes' && l.famille !== famille) return false;
    if (type !== 'tous' && l.kind !== type) return false;
    if (!needle) return true;
    return fold(`${l.nom} ${l.fournisseur} ${l.famille} ${l.licence}`).includes(needle);
  });
}

/** Les comptes par état, pour l'en-tête : chaque nombre vient de la liste. */
export function compterParEtat(lignes = []) {
  const counts = { live: 0, muet: 0, 'jamais-lu': 0, fermee: 0 };
  for (const l of lignes) if (l.etat in counts) counts[l.etat] += 1;
  return counts;
}
