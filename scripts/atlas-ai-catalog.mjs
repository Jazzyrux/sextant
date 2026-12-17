/**
 * Procédures ATLAS réutilisables par le chat IA.
 *
 * Ce module ne contient aucune donnée métier : seulement des procédures qui
 * disent quel outil ATLAS appeler et quelles règles de preuve respecter.
 * Le catalogue public est généré par `scripts/build-ai-catalog.mjs` à partir
 * de ce fichier, des skills du dépôt (`.agents/skills`) et des connecteurs
 * natifs (`public/atlas/connectors`).
 */
export const BUILTIN_SKILLS = Object.freeze([
  Object.freeze({
    id: 'atlas:zone-analyse',
    tool: 'atlas_zone_flux',
    name: 'Analyser une zone avec les flux réels',
    description: 'Interroge /api/atlas/zone-flux pour la couche et la bbox du contexte, puis rend les chiffres exacts et le blocage éventuel.',
    source: 'scripts/atlas-ai-catalog.mjs',
    procedure: [
      'Appelle atlas_zone_flux avec la couche demandée et la bbox du contexte.',
      'Cite le nombre d’objets, d’objets lus, de pages, la source et la licence.',
      'Si la réponse porte un blocage, recopie ses chiffres (objets lus, pages, octets, latence, statut) sans les arrondir.',
      'Propose ensuite d’afficher la couche sur le globe avec atlas_select_layer et atlas_globe_focus.',
    ].join(' '),
  }),
  Object.freeze({
    id: 'atlas:sources-zone',
    tool: 'atlas_zone_sources',
    name: 'Découvrir les sources d’une zone',
    description: 'Interroge /api/atlas/zone-sources pour le pays et la bbox du contexte.',
    source: 'scripts/atlas-ai-catalog.mjs',
    procedure: [
      'Appelle atlas_zone_sources avec le pays et la bbox du contexte.',
      'Liste uniquement les sources réellement renvoyées, avec leur protocole et leur état.',
      'Ne complète jamais une liste vide par des sources supposées.',
    ].join(' '),
  }),
  Object.freeze({
    id: 'atlas:trajet',
    tool: 'atlas_zone_travel',
    name: 'Calculer un trajet réel',
    description: 'Interroge /api/atlas/zone-travel avec les lieux ou coordonnées demandés.',
    source: 'scripts/atlas-ai-catalog.mjs',
    procedure: [
      'Appelle atlas_zone_travel avec from et to, ou q pour un géocodage.',
      'Rends la distance, la durée et le mode seulement s’ils figurent dans la réponse.',
      'Si le calcul échoue, cite le blocage chiffré et ne fabrique aucune distance.',
    ].join(' '),
  }),
  Object.freeze({
    id: 'atlas:referentiels',
    tool: 'atlas_zone_referentials',
    name: 'Lire un référentiel NAF ou effectif',
    description: 'Interroge /api/atlas/zone-referentials pour le référentiel demandé.',
    source: 'scripts/atlas-ai-catalog.mjs',
    procedure: [
      'Appelle atlas_zone_referentials avec name=naf ou name=effectif.',
      'Cite le nombre de catégories et la source renvoyée.',
      'Si le référentiel est bloqué, recopie le statut et la demande en échec.',
    ].join(' '),
  }),
  Object.freeze({
    id: 'atlas:wfs-zone',
    tool: 'atlas_wfs_zone',
    name: 'Lire un flux WFS par zone',
    description: 'Interroge /api/atlas/wfs-zone pour une couche WFS et la bbox du contexte.',
    source: 'scripts/atlas-ai-catalog.mjs',
    procedure: [
      'Appelle atlas_wfs_zone avec la couche WFS demandée et la bbox du contexte.',
      'Cite les objets, les pages, les octets et la source.',
      'En cas de blocage, recopie les chiffres exacts sans les reformuler.',
    ].join(' '),
  }),
  Object.freeze({
    id: 'atlas:couches',
    tool: 'atlas_list_layers',
    name: 'Choisir une couche réelle',
    description: 'Liste les couches ATLAS disponibles et sélectionne celle qui correspond à la demande.',
    source: 'scripts/atlas-ai-catalog.mjs',
    procedure: [
      'Appelle atlas_list_layers pour obtenir les identifiants réels.',
      'Ne propose jamais un identifiant de couche absent de la réponse.',
      'Pour afficher une couche, appelle atlas_select_layer puis atlas_globe_focus.',
    ].join(' '),
  }),
  Object.freeze({
    id: 'atlas:simulation',
    tool: 'atlas_simulation',
    name: 'Exécuter une simulation ATLAS',
    description: 'Exécute un cas du catalogue ou des paramètres libres sur les données réelles des routes ATLAS et rend score, rendu, tableau et exports.',
    source: 'scripts/atlas-ai-catalog.mjs',
    procedure: [
      'Appelle atlas_simulation avec cas (par exemple ATL-00001) ou avec type et zone/bbox.',
      'Cite le score, le nombre de mailles, le rendu et les sources réellement renvoyées.',
      'Si la réponse est bloquée, recopie chaque blocage numéroté avec sa source et ses chiffres ; ne fabrique aucun résultat.',
      'Donne les liens exports.csv, exports.texte, exports.geojson et exports.pdf pour télécharger le résultat.',
    ].join(' '),
  }),
]);
