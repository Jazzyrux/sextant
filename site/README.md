# Site publié — application et état

GitHub Pages sert deux pages, produites par un seul workflow, un seul artefact :

| chemin | contenu |
|---|---|
| `/sextant/` | l'application Sextant, construite par le build du dépôt (`npm run build` = `vite build`) |
| `/sextant/statut/` | l'écran de contrôle : dernier commit, API, chaînes, coffre, workflows, couches |

## Pourquoi un build particulier

Le dépôt se construit sans `base`, pour un serveur qui sert la racine `/`. GitHub Pages
sert un dépôt de projet sous `/sextant/`. `site/build-app.mjs` passe donc `base` et
`outDir` à la ligne de commande de Vite, sans changer la configuration du dépôt.

Trois retouches après la construction, toutes dans la sortie :

- les fichiers de Cesium sont remontés de `<sortie>/sextant/cesium` vers `<sortie>/cesium`
  (le greffon colle la base au dossier de sortie) ;
- les chemins absolus `/logo.svg`, `/mic.svg`, `/pin.svg` reçoivent la base ;
- `favicon.ico` et `site/app/statique.js` sont ajoutés.

## Ce que la version statique ne peut pas faire

Aucun serveur ne tourne derrière GitHub Pages. `site/app/statique.js` répond aux appels
`/api/…` et `/health` par un refus JSON (503) au lieu d'un 404 de fichier, et affiche une
bande qui le dit. La carte, l'interface et les fichiers publiés fonctionnent ; l'API des
registres, la parole et les flux temps réel ne fonctionnent pas.

## L'écran de contrôle

`site/build.mjs` lit `obsidian/` (lecture seule), `chain/` (lecture seule),
`services/registers/openapi.json`, `data/sources/layers.json` et l'API Actions, puis écrit
`statut/data/etat.json` et `statut/data/version.json`. Aucun jeton ne quitte le runner.

La page `statut/app.js` lit `./data/etat.json`, demande le sha de tête de `main` à l'API
GitHub publique toutes les 30 s et au retour sur l'onglet, recharge les données quand le
sha change, garde la position de lecture, et retombe sur `data/version.json` si l'API ne
répond pas.

## Fichiers

- `build-app.mjs` : construit l'application et ajuste la sortie.
- `app/statique.js` : avis de version statique, ajouté à l'index de l'application.
- `build.mjs` : écrit les données et les pages de `/statut/`.
- `public/` : page, style, `vue.js`, `app.js` de l'écran de contrôle.
- `worker.js` : module partagé des fonctions de lecture.
- `verifier.mjs` : contrôle de CI, sans réseau.
- `essai.mjs` : essai local des fonctions de lecture.
