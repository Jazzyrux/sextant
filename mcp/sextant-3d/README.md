# `sextant-3d` — le MCP de l'agent, pas du produit

Un serveur MCP **stdio** qui sert trois choses à une session d'agent :

1. **la bibliothèque front** — `src/ui/bibliotheque/composants/**/*.vue` et
   `objets/**/*.js`, lus sur le disque : catalogue, nombre de lignes, source ;
2. **un rendu 3D hors navigateur** de la géométrie publiée par un pont Revit
   (ou du jeu de test local, toujours étiqueté `fixture`) : projection
   isométrique en SVG, plus un rasteriseur PNG pour contrôler l'image.
3. **le coffre Obsidian** — `obsidian/` lu en **lecture seule** : `CONTEXTE.md` en
   point d'entrée, `INDEX.md`, recherche dans les notes, lecture d'une note,
   liste des 52 actions. Mode d'emploi : `docs/MCP-COFFRE.md`.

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
| `atlas_modele_personnel` | interroge le modèle personnel ATLAS (poids JSON versionnés) : propose outil, couche, paramètres et confiance ; repli propre si indisponible ou peu sûr | `ok` (avec `disponible` / `repli`) |

Cinq outils `coffre_*` et quatre ressources servent le coffre Obsidian : voir
`docs/MCP-COFFRE.md`. La ressource `atlas://modele-personnel` rend la fiche du
modèle personnel ATLAS (version, classes, métriques avant/après, chemins, limites) ;
voir `docs/ATLAS-MODELE-PERSONNEL.md`. Le chemin du modèle peut être remplacé par
la variable d’environnement `ATLAS_POLICY_MODEL` (défaut :
`public/data/atlas-policy/policy-model.json`).

Aucun de ces outils n'invente une coordonnée : une ligne sans position publiée
n'est pas une primitive, un pont sans outil de géométrie est `sans-geometrie`,
et un rendu `fixture` porte `sources: ['fixture']` dans son SVG comme dans sa
réponse.

## Vérifier

```sh
node --test mcp/sextant-3d/*.test.mjs
```

Les tests couvrent le handshake, `tools/list`, `resources/list`, `resources/read`,
les erreurs JSON-RPC (-32601, -32602, -32700) et la survie du process, la lecture
d'un pont qui publie des boîtes, un pont sans géométrie, un pont injoignable, un
transport SSE, le déterminisme de la projection et la validité du PNG, ainsi que
la lecture du coffre (contexte, index, note, recherche, tâches globales).

## Fichiers

- `server.mjs` — le serveur (JSON-RPC, outils, ressources, validation d'arguments).
- `modelePersonnel.mjs` — lecture du modèle personnel ATLAS et repli propre.
- `bibliotheque.mjs` — scan et lecture de `src/ui/bibliotheque/`.
- `coffre.mjs` — lecture seule de `obsidian/` (contexte, index, recherche, note, tâches).
- `revit.mjs` — client MCP streamable HTTP (JSON et SSE), statuts honnêtes.
- `primitives.mjs` — normalisation des lignes en boîtes + jeu de test.
- `projection.mjs` — projection isométrique, SVG.
- `rasteriser.mjs` — les mêmes polygones en PNG (`node:zlib` seulement).
- `demo.sh` — la session de démonstration.
