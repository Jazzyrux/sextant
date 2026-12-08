# Sources BIM Revit (pont MCP)

Cette famille répond à une question précise : **où est le BIM dans Sextant ?**
Un modèle Autodesk Revit n’est pas un fichier que ce serveur lit tout seul. Ce
qui est catalogué ici, c’est le **pont MCP** (`revit-mcp` et ses équivalents)
qui tourne à côté de Revit et répond en Model Context Protocol sur HTTP.

L’inventaire ne recopie pas un modèle : il recense **une entrée par capacité**
que le pont peut exposer, et il les sonde pour de vrai.

## Configuration

Une seule variable, aucune valeur par défaut, aucun hôte inventé :

| Variable              | Effet                                                            |
| --------------------- | ---------------------------------------------------------------- |
| `GEV_REVIT_MCP_URL`   | URL HTTP du pont Revit, par exemple `http://127.0.0.1:8787/mcp` ; |

Sans elle, les neuf entrées restent `needs-config` : rien n’est supposé
configuré, rien n’est marqué vert.

## Les capacités cataloguées

| Id           | Ce qu’elle apporte                                   |
| ------------ | ---------------------------------------------------- |
| `model`      | Informations projet (nom, numéro, adresse, unités)   |
| `elements`   | Éléments du modèle, catégorie, famille, niveau       |
| `categories` | Catégories et types chargés, avec leurs volumes      |
| `parameters` | Paramètres d’éléments ou de types, valeur et unité   |
| `levels`     | Niveaux et élévations en unités du projet            |
| `rooms`      | Pièces, surfaces, niveau, contour                    |
| `sheets`     | Feuilles de publication et vues qu’elles portent     |
| `schedules`  | Nomenclatures : champs déclarés et lignes Revit      |
| `families`   | Familles chargées, catégorie, nombre de types        |

Chaque entrée porte sa licence (`conditions Autodesk Revit`), son opérateur,
les champs qu’elle rend (`provides`) et le fichier qui la possède :
`services/starnet/agents/revitSources.js`.

## Ce que la sonde fait réellement

`probeRevit()` dans `revitSources.js` :

1. ouvre une session MCP (`initialize`, `notifications/initialized`) ;
2. liste les outils (`tools/list`) ;
3. choisit l’outil de lecture du modèle (`get_elements`, `model_info`, … à
   défaut le premier outil qui déclare un schéma) ;
4. l’appelle (`tools/call`) et **compte les lignes réellement reçues**.

Verdicts possibles, jamais confondus :

| Verdict        | Sens                                                          |
| -------------- | ------------------------------------------------------------- |
| `data`         | le pont a répondu et des lignes sont revenues                 |
| `empty`        | le pont a répondu, sans aucune ligne lisible : pas un succès  |
| `token`        | 401/403 : un jeton est demandé (le challenge est conservé)    |
| `transient`    | délai, socket, 5xx : à retenter, ce n’est pas un verdict       |
| `endpoint`     | l’URL ne répond pas comme un pont MCP                         |
| `needs-config` | `GEV_REVIT_MCP_URL` absent : rien n’a été tenté               |

Aucune coordonnée n’est fabriquée : un élément ou une pièce sans position
publiée reste sans position. Aucun modèle n’est supposé exister.

## Recensement : « reconnecter toutes les sources »

Le recensement (`services/starnet/agents/sourceCensus.js`) sonde les entrées
sondables de l’inventaire. Pour le BIM et pour les serveurs MCP, il ne se
contente pas d’un code HTTP : il **lit les données** (un `tools/call`) et
enregistre `records`, le nombre de lignes obtenues, à côté du statut et de la
latence.

Un passage complet, explicite et borné :

```bash
curl -s -X POST localhost:3001/api/businesses/sources/census/run \
  -H 'Content-Type: application/json' -d '{"all":true}'
```

`{"limit":0}` fait la même chose. Sans `all`, un passage reste une fenêtre de
six entrées, en tournant. Un balayage complet utilise au plus six sondes en
parallèle, huit secondes par sonde, et s’arrête au bout de trois minutes : ce
qu’il n’a pas atteint est compté dans `deferred`, jamais marqué vert.

```bash
# La famille seule, avec ses statuts et sa santé
curl -s 'localhost:3001/api/businesses/sources/inventory?family=revit'

# L’état du recensement, dont le total de lignes réellement lues
curl -s localhost:3001/api/businesses/sources/census
```

## Ce qui n’est pas fait, sans le cacher

- Aucun pont n’est installé par Sextant : `revit-mcp` se lance à côté de Revit,
  sur la machine de l’opérateur.
- Un pont configuré n’est pas un modèle lu : `ready` veut dire « URL fournie »,
  `data` veut dire « des lignes sont revenues ».
- Aucune donnée BIM n’est importée dans la base mère par cette famille : elle
  rend le pont lisible, mesurable et honnête.

## Vérifier sans Revit : le pont de test

`scripts/revit-mcp-fixture.mjs` est une **fixture de vérification**, pas un
Revit : elle répond au même handshake MCP (`initialize`, `tools/list`,
`tools/call`) avec neuf lignes d’exemple déclarées dans le fichier, sans
coordonnée inventée. Elle sert à prouver le chemin complet (sonde → recensement
→ inventaire → MCP → écran) sur une machine sans Autodesk.

```bash
node scripts/revit-mcp-fixture.mjs --port 4191
GEV_REVIT_MCP_URL=http://127.0.0.1:4191/mcp npm run starnet
# puis, depuis l’écran ADMIN · CONNEXIONS ou par MCP :
curl -s -X POST localhost:4180/api/businesses/sources/census/run \
  -H 'Content-Type: application/json' -d '{"all":true}'
curl -s 'localhost:4180/api/businesses/sources/inventory?family=revit'
```

Le pont n’est jamais présenté comme un vrai Revit, et sans
`GEV_REVIT_MCP_URL` la famille reste `needs-config`.

## Sans Revit : empreintes → volumes extrudés

La chaîne « données publiques → géométrie de bâtiment → maquette 3D » ne
dépend pas d'Autodesk pour exister : `mcp/sextant-3d/empreintes.mjs` extrude les
empreintes publiées (OpenStreetMap, export Overpass `out geom;`, cadastre) et
`mcp/sextant-3d/empreintes-demo.mjs` en écrit un SVG isométrique (et un PNG, et
un GeoJSON 3D).

```bash
node mcp/sextant-3d/empreintes-demo.mjs --lod 2 \
  --sortie artifacts/empreintes-3d.svg --png artifacts/empreintes-3d.png \
  --geojson artifacts/empreintes-3d.geojson
node mcp/sextant-3d/empreintes-demo.mjs --entree export-overpass.geojson
```

Règles, tenues par `mcp/sextant-3d/empreintes.test.mjs` :

- hauteur = `height` / `building:height`, sinon `building:levels` × 3 m ; sans
  hauteur publiée l'empreinte est **comptée, pas extrudée** (`sansHauteur`) ;
- `--lod 2` ajoute un plancher par niveau **publié** (une hauteur seule ne dit
  pas combien d'étages) ;
- une parcelle en L est triangulée par découpe d'oreilles, pas par éventail ;
- la sortie publie `aireTotale`, `hauteurMax`, `comptes` et le maillage
  (`sommets`, `faces`), jamais une capture opaque ;
- un quartier de démonstration est synthétique et porte `sources: ['fixture']`.

Ce que la chaîne ne remplace pas : un modèle Revit réel (murs, ouvertures,
niveaux nommés, nomenclatures). Elle produit un **massing** honnête à partir du
seul publié, ce qui suffit à simuler une ville à l'échelle d'un quartier et à
voir la géométrie sans licence Autodesk.

## Vérifier

```bash
node --test services/starnet/agents/revitSources.test.mjs \
  services/starnet/agents/sourceInventory.test.mjs \
  services/starnet/agents/sourceCensus.test.mjs \
  services/starnet/agents/revitBridge.test.mjs
node --test mcp/sextant-3d/*.test.mjs
```
