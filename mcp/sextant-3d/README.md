# `sextant-3d` — le MCP de l'agent, pas du produit

Un serveur MCP **stdio** qui sert deux choses à une session d'agent :

1. **la bibliothèque front** — les composants `.vue` de `src/shell/ui/` et de
   `src/shell/sheets/`, et les modules `.js` de `src/shell/`, lus sur le disque :
   catalogue, catégorie, nombre de lignes, source ;
2. **un rendu 3D hors navigateur** de la géométrie publiée par un pont Revit
   (ou du jeu de test local, toujours étiqueté `fixture`) : projection
   isométrique en SVG, plus un rasteriseur PNG pour contrôler l'image.

Zéro dépendance npm. JSON-RPC 2.0, une ligne = un message, diagnostics sur
stderr, bannière `sextant-3d MCP ready` au démarrage.

## Lancer

```sh
node mcp/sextant-3d/server.mjs                       # pont par défaut 127.0.0.1:4191
node mcp/sextant-3d/server.mjs --base http://127.0.0.1:4192/mcp --root /chemin/du/checkout
./mcp/sextant-3d/demo.sh                             # session réelle : initialize → tools/list → appels
```

## Outils

| Outil | Rôle | Statuts |
| --- | --- | --- |
| `bibliotheque_lister` | catalogue des composants et objets, depuis le disque | `ok`, `absente` |
| `bibliotheque_lire` | source d'une entrée par nom, insensible à la casse et aux accents | `ok`, `inconnu` (+ `suggestions`) |
| `revit_geometrie_lire` | handshake MCP réel vers un pont, `tools/list`, appel de son outil de géométrie | `ok`, `injoignable`, `sans-geometrie`, `erreur` |
| `revit_rendre_3d` | projection isométrique → SVG écrit sur disque, avec les comptes | `ok`, `injoignable`, `sans-geometrie`, `refus` |
| `empreintes_rendre_3d` | empreintes publiées (OSM/Overpass) → volumes extrudés → SVG isométrique, **sans Revit** | `ok`, `vide`, `absente`, `refus` |

Aucun de ces outils n'invente une coordonnée : une ligne sans position publiée
n'est pas une primitive, un pont sans outil de géométrie est `sans-geometrie`,
et un rendu `fixture` porte `sources: ['fixture']` dans son SVG comme dans sa
réponse.

## Sans Revit : empreintes → volumes

Un pont Revit ne sert que si un modèle existe. Ce qui existe toujours, c'est
l'empreinte publique d'un bâtiment et, parfois, sa hauteur publiée.
`empreintes.mjs` fabrique donc le seul volume honnête possible sans Revit :

- hauteur lue dans `height` / `building:height`, sinon `building:levels` ×
  `hauteurNiveauM` (3 m par défaut) — **jamais devinée** ; sans l'une ou
  l'autre, l'empreinte est comptée `sansHauteur` et ne devient aucun volume,
  sauf `hauteurDefautM` passé explicitement (`hauteurSource: 'défaut'`) ;
- géométrie fermée de trois points minimum : une empreinte invalide est comptée
  `sansGeometrie` ;
- triangulation par découpe d'oreilles, donc une parcelle en L reste dans son
  empreinte (méthode publiée : `oreilles` ou `eventail`) ;
- sortie : `primitives` (boîtes pour la projection), `maillage` (sommets +
  faces sol/toit/murs) et `versGeoJson3D()` (MultiPolygon `[lon, lat, z]`).

```sh
node mcp/sextant-3d/empreintes-demo.mjs --lod 2 \
  --sortie artifacts/empreintes-3d.svg --geojson artifacts/empreintes-3d.geojson
node mcp/sextant-3d/empreintes-demo.mjs --entree export-overpass.geojson
```

Le quartier de démonstration est **synthétique** (`sources: ['fixture']`) et
comprend volontairement une empreinte sans hauteur : le résumé affiche
`retenues: 4, sansHauteur: 1`. Un export Overpass (`out geom;`) se passe en
entier par `--entree`, ou par l'outil MCP `empreintes_rendre_3d`.

## Vérifier

```sh
node --test mcp/sextant-3d/*.test.mjs
```

Les tests couvrent le handshake, `tools/list`, les erreurs JSON-RPC (-32601,
-32602, -32700) et la survie du process, la lecture d'un pont qui publie des
boîtes, un pont sans géométrie, un pont injoignable, un transport SSE, le
déterminisme de la projection et la validité du PNG.

## Fichiers

- `server.mjs` — le serveur (JSON-RPC, outils, validation d'arguments).
- `bibliotheque.mjs` — scan et lecture de `src/shell/ui/`, `src/shell/sheets/` et des modules `src/shell/*.js`.
- `revit.mjs` — client MCP streamable HTTP (JSON et SSE), statuts honnêtes.
- `primitives.mjs` — normalisation des lignes en boîtes + jeu de test.
- `projection.mjs` — projection isométrique, SVG.
- `empreintes.mjs` — empreintes GeoJSON → volumes extrudés (boîtes, maillage, GeoJSON 3D).
- `empreintes-demo.mjs` — la même chaîne en ligne de commande (SVG, GeoJSON, PNG).
- `rasteriser.mjs` — les mêmes polygones en PNG (`node:zlib` seulement).
- `demo.sh` — la session de démonstration (Revit + empreintes).
