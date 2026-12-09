# Site — état réel de Sextant

Page publique, en lecture seule, en français. Elle montre ce qui est déployé aujourd'hui et rien de plus.
URL : https://jazzyrux.github.io/sextant/

## Architecture : fichiers générés au moment du build

Le workflow relit le dépôt et écrit `site/dist/data/etat.json` et `site/dist/data/version.json`
à chaque poussée, puis publie `site/dist` sur GitHub Pages. Aucun jeton ne part dans la page :
le seul jeton est celui du workflow, qui reste dans le runner.

- `build.mjs` : lit `obsidian/`, `chain/`, `services/registers/openapi.json`, `data/sources/layers.json`,
l'API Actions, et écrit les fichiers du site.
- `public/` : la page, le style, `vue.js` (rendu), `app.js` (rafraîchissement).
- `verifier.mjs` : contrôle de CI, sans réseau.
- `essai.mjs` : essai local des fonctions de lecture.
- `worker.js` : module partagé des fonctions de lecture (API, coffre, chaînes, couches).

## Rafraîchissement

Toutes les 30 s et au retour sur l'onglet, `app.js` demande le sha de tête de `main` à
l'API GitHub publique. Si le sha change, la page recharge `data/etat.json` et met l'écran à jour
sans clic, en gardant la position de lecture. Si un appel échoue, elle garde les dernières données
et affiche l'heure du dernier succès. L'indicateur dit « à jour » ou « nouvelle version », avec l'heure.

Si l'API GitHub ne répond pas, la page retombe sur le sha publié dans `data/version.json`,
e qui permet de voir tout de même les changements déjà publiés.

## Portée

Le site ne lit que : `services/registers/openapi.json`, `data/sources/layers.json`,
`obsidian/` (lecture seule), `chain/` (lecture seule), et l'API Actions. Il n'écrit rien dans ces dossiers.
