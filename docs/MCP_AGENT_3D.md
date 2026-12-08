# MCP pour l'agent : bibliothèque front et rendu 3D Revit

`mcp/sextant-3d/` est un serveur MCP **pour la session d'agent**, pas pour
l'application : il ne s'ajoute ni à `server/mcp/` (le MCP produit, voir
[MCP_SETUP.md](MCP_SETUP.md)) ni aux surfaces de l'app. Il donne à l'agent deux
capacités qu'il n'a pas en lisant des fichiers :

- interroger la bibliothèque de composants et d'objets front
  (`src/shell/ui/`, `src/shell/sheets/` et les modules `src/shell/*.js`) —
  inventaire, catégorie, lignes, source ;
- **rendre un modèle Revit en 3D sans navigateur**, à partir de la géométrie
  qu'un pont MCP Revit publie réellement.

## Activer côté client

Le client lit `.mcp.json` à la racine du dépôt (Claude Code, Cursor et les
clients qui acceptent la forme `mcpServers`). Chemins **absolus**, un argument
par entrée — un client ne charge pas le profil du shell :

```json
{
  "mcpServers": {
    "sextant-3d": {
      "command": "node",
      "args": ["/chemin/absolu/sextant/mcp/sextant-3d/server.mjs"],
      "env": { "SEXTANT_REVIT_MCP_URL": "http://127.0.0.1:4191/mcp" }
    }
  }
}
```

Le `.mcp.json` du dépôt porte déjà le chemin de ce checkout. Ailleurs :

```sh
claude mcp add sextant-3d -- node /chemin/absolu/sextant/mcp/sextant-3d/server.mjs
codex mcp add sextant-3d -- node /chemin/absolu/sextant/mcp/sextant-3d/server.mjs
```

Redémarrer complètement le client : il garde le serveur qu'il a démarré.
Vérification en une commande, sans client :

```sh
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  | node mcp/sextant-3d/server.mjs
```

La bannière `sextant-3d MCP ready — racine … — pont …` part sur stderr : c'est
elle qui distingue « mauvais chemin » d'« arguments manquants ».

## Le rendu 3D

Le pont Revit est celui que `services/starnet/agents/revitSources.js` sonde :
`GEV_REVIT_MCP_URL` (streamable HTTP, chemin `/mcp`). Le serveur ouvre une vraie
session (`initialize` → `notifications/initialized` → `tools/list` →
`tools/call`), cherche un outil dont le nom contient `geometr`, et normalise les
lignes qu'il rend en **boîtes** `{ id, categorie, niveau, min:[x,y,z], max:[x,y,z] }`.

Rien n'est inventé :

| Situation | Statut | Ce que l'agent reçoit |
| --- | --- | --- |
| pont absent / port fermé | `injoignable` | l'erreur exacte, aucun volume |
| pont sans outil de géométrie | `sans-geometrie` | la liste de ses outils |
| lignes sans coordonnées | `sans-geometrie` | `lignes`, `sansPosition` |
| pont qui publie des boîtes | `ok` | primitives + comptes |

```sh
# sans navigateur : un SVG, écrit dans le dépôt
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"revit_rendre_3d","arguments":{"source":"pont","base":"http://127.0.0.1:4191/mcp","sortie":"artifacts/revit-3d.svg"}}}' \
  | node mcp/sextant-3d/server.mjs
```

`source: "fixture"` rend un bâtiment synthétique déclaré dans
`primitives.mjs` ; son SVG comme sa réponse portent `sources: ['fixture']`, pour
qu'une maquette de test ne passe jamais pour un modèle.

Pour contrôler l'image sans navigateur, `rasteriser.mjs` peint **les mêmes
polygones** en PNG (`node:zlib` seulement) :

```sh
node -e "import('./mcp/sextant-3d/revit.mjs').then(async ({lireGeometrie})=>{const {rendrePng}=await import('./mcp/sextant-3d/rasteriser.mjs');const l=await lireGeometrie({base:'http://127.0.0.1:4191/mcp'});if(l.etat!=='ok')throw new Error(l.etat);require('fs').writeFileSync('artifacts/revit-3d-pont.png',rendrePng(l.primitives,{largeur:1000,hauteur:700}).png)})"
```

Le fixture du dépôt (`node scripts/revit-mcp-fixture.mjs --port 4192`) publie
`get_geometry` avec dix volumes sur trois niveaux : de quoi prouver la chaîne
complète sans Autodesk Revit installé.

## Sans Revit du tout : empreintes → volumes

`empreintes_rendre_3d` couvre le cas où aucun modèle n'existe : l'empreinte
publique (OpenStreetMap, cadastre, export Overpass `out geom;`) suffit à
fabriquer un volume, à la hauteur **publiée**.

```sh
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"empreintes_rendre_3d","arguments":{"entree":"export-overpass.geojson","niveauDetail":2,"sortie":"artifacts/empreintes-3d.svg"}}}' \
  | node mcp/sextant-3d/server.mjs
```

Ce que l'outil refuse de faire, et pourquoi c'est le point :

| Situation | Statut | Ce que l'agent reçoit |
| --- | --- | --- |
| empreinte sans hauteur ni niveaux | exclue | `comptes.sansHauteur`, aucun volume |
| empreinte de moins de trois points | exclue | `comptes.sansGeometrie` |
| `entree` / `sortie` hors du dépôt | `refus` | le chemin fautif |
| fichier absent | `absente` | le chemin demandé |

Le résumé rend `primitives`, `mesh: { sommets, faces }`, `aireTotale`,
`hauteurMax` et `comptes`, plus `sources: ['fichier:…']` ou `['fixture']`.

## Ce que l'édition publiée ne peut pas faire

Le Worker déployé (Sites/Cloudflare) n'exécute ni ce serveur MCP ni ce rendu :
un Worker n'a pas de système de fichiers, pas de processus local et pas d'accès
au pont Revit qui tourne à côté d'un Revit desktop. La chaîne
empreintes → volumes reste donc **locale à la machine de l'opérateur**, où elle
tourne sans Revit ; ce qui est publié, c'est la carte et ses couches, pas la
maquette. Aucun contournement n'est tenté : un rendu 3D servi par le Worker
serait une image figée présentée comme un modèle vivant.
