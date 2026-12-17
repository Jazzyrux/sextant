# Accueil allégé et mesure du premier écran (étape 38)

## Écart étape 36 / étape 37

L’écart n’est pas une régression de poids :

- `9 918 o` (étape 36) est la taille **transférée compressée** du HTML
  (`transferSize`, zstd) ; `30 976 o` (étape 37) est la taille **décodée**
  (`decodedBodySize`, curl). Le même document pèse ~9,6 Ko compressé et
  ~31 Ko décodé.
- `116` ressources (étape 36) et `202` (étape 37) ne comptent pas la même
  fenêtre : à `load`, seules 4 à 30 ressources sont chargées ; après ~2,5 s,
  `boot-deferred.js` a chargé 62 JS, 14 CSS, les APIs et les tuiles ArcGIS
  (108 desktop / 30–39 mobile).
- FCP/LCP varient avec le réseau : 5 essais live avant donnent desktop
  FCP/LCP 108–328 ms (médiane ~204–208), mobile 176–200 ms (médiane 184).

## Mesures avant (site publié, cache désactivé, 5 essais)

| Écran | FCP/LCP médian | load médian | responseEnd médian | Ressources à load | Ressources après 2,5 s | Transféré / décodé | JS | CSS | API | Tuiles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Desktop 1440×900 | 204–208 ms | 200 ms | 144 ms | 4–30 | 196–202 | 1,726 Mo / 6,522 Mo | 63 (1,065 Mo) | 14 (39 Ko) | 5 (175 Ko) | 108 |
| Mobile 390×844 | 184 ms | 257 ms | 109 ms | 4–30 | 124–133 | 1,726 Mo / 6,522 Mo | 63 (1,065 Mo) | 14 (39 Ko) | 5 (175 Ko) | 39 |

Ce qui pesait après le premier rendu : `cartography-data.js` (310 Ko zstd /
1,09 Mo décodé), `data.js` (196 Ko / 929 Ko), `/api/atlas/taxis` (134 Ko /
1,48 Mo), `plu-read-state.json` (56 Ko / 351 Ko), `/api/ai/catalog` (27 Ko /
304 Ko), `place-sheet.js` (65 Ko / 247 Ko), 21 modules optionnels, et deux
appels externes de `buildings3d.js` (geo.api.gouv.fr, manifeste BDTOPO).

## Changements

- `public/atlas/boot-deferred.js` : le premier lot garde le globe, le relief,
  la cartographie, l’expérience, les infocards et le hub (13 modules). Le reste
  est séparé en `LAZY_PLACE` (fiche de lieu), `LAZY_OPTIONAL` (21 modules
  d’outils) et `LAZY_AI` (`ai-workspace.js` + `ai-workspace.css`). Les
  modules de lieu et optionnels partent à la première interaction
  (`pointerdown`, `keydown`, `wheel`, `touchstart`) ou via
  `ATLAS_LOAD_PLACE` ; l’IA part à l’ouverture de l’assistant (`aiPanel` ou
  `ATLAS_EXPERIENCE.action('ai')`), avec un wrapper qui charge puis ouvre.
- `public/atlas/app.js` : si `atlasPlaceAt` n’est pas encore chargé au clic,
  le clic appelle `ATLAS_LOAD_PLACE()` puis relance la fiche de lieu.
- `public/atlas/taxis-live.js` : le boot ne lit plus `/api/atlas/taxis` ; le
  catalogue part à l’ouverture du tiroir Couches ou via `load()`/`toggle()`.
- `public/atlas/live-layers.js` : `plu-read-state.json` n’est plus attendu au
  boot ; il part à l’ouverture du tiroir Couches ou du catalogue.
- `public/atlas/buildings3d.js` : les appels départements et manifeste BDTOPO
  partent seulement quand les bâtiments sont activés (`setEnabled(true)`).
- `index.html` : préchargement de la police `SpaceGrotesk_400Regular.ttf`
  uniquement ; le préchargement de la texture du globe (324 Ko) a été testé
  puis retiré car il retardait le premier rendu. Versions incrémentées :
  `boot-deferred.js?v=20261217b`, `app.js?v=20261217c`,
  `live-layers.js?v=20261217c`, `taxis-live.js?v=20261217b`,
  `buildings3d.js?v=20261217a`.

## Mesures après (aperçu local du commit, cache désactivé, 5 essais)

| Écran | FCP/LCP médian | load médian | responseEnd médian | Ressources à load | Ressources après 2,5 s | Transféré / décodé | JS | CSS | API | Tuiles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Desktop 1440×900 | 452 ms | 904 ms | 191 ms | 20 | 169 | 1,347 Mo / 3,707 Mo | 38 (918 Ko) | 14 | 1 | 109 |
| Mobile 390×844 | 464 ms | 1 042 ms | 208 ms | 20 | 70 | 1,348 Mo / 3,707 Mo | 38 (918 Ko) | 14 | 1 | 10 |

Le FCP local n’est pas comparable au live : l’aperçu Vite sert les modules
non regroupés et ajoute `/@vite/client`. À noter que l’API `/api/starnet/map`
répond 503 dans l’aperçu local (proxy sans Worker) ; elle répond en production.

Gains : 25 JS en moins, 0,379 Mo transférés et 2,815 Mo décodés en moins,
ressources après 2,5 s 169 au lieu de 196–202 (desktop) et 70 au lieu de
124–133 (mobile). Au repos, l’IA, la fiche de lieu, les modules optionnels,
l’état PLU et le catalogue taxis ne sont pas chargés (`hasAI`, `hasPlace`,
`hasOptional`, `pluLoaded` faux).

Vérifications fonctionnelles sur l’aperçu local : l’IA se charge et s’ouvre
depuis le tiroir ATLAS IA ; le tiroir Couches charge l’état PLU et le
catalogue taxis ; un clic sur la carte charge la fiche de lieu et les modules
optionnels ; relief au repos 0 `render()` et 0 long task ; Landes zoom 198 :
244 357 routes dessinées ; mobile 390×844 : 0 contrôle visible < 44 px,
`scrollWidth` 390.

## Mesure en ligne après UNE publication

Publication production `req-atlas-etape38-20261217-1` (site publié, secrets
Token Harbor et NASA intacts). Accueil 1440×900, cache désactivé, un essai :
FCP/LCP 452 ms, `load` 499 ms, `responseEnd` 304 ms, HTML 9 946 o transférés /
31 456 o décodés, 10 ressources à `load`, 167 après 2,5 s (36 JS, 13 CSS,
2 API, 109 tuiles ; 1,259 Mo transférés / 3,600 Mo décodés ; JS 827 Ko /
2,906 Mo décodés), 0 erreur console, 0 réponse en erreur.

Au repos, l’IA, la fiche de lieu, les modules optionnels, l’état PLU et le
catalogue taxis ne sont pas chargés. Vérifié en ligne : l’IA se charge et
s’ouvre depuis le tiroir ATLAS IA ; le tiroir Couches charge l’état PLU et le
catalogue taxis ; un clic sur la carte charge la fiche de lieu et les modules
optionnels ; relief 0 `render()` et 0 long task au repos ; Landes zoom 198 :
244 357 routes dessinées. `/api/ai/status` : Token Harbor,
`deepseek-v4.1-flash:free`, joignable. `/api/atlas/simulation-qualite` :
980 réels / 20 bloqués / 0 erreur.
