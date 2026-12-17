# Dessin des routes WFS fluide (étape 37)

Les routes WFS (Landes, desktop zoom 198 : 244 357 routes ; mobile zoom 330 :
92 816 routes) restent toutes dessinées, en lignes complètes, sans plafond ni
coupe. Seul le découpage du travail change.

## Profil avant

Mesures sur le site publié `1e6a2b1b` (étape 35 + 36), Playwright, profil
`logiciel`, cache désactivé.

| Écran | Durée totale | Chargement | Dessin | Long tasks (total / max) | Long tasks dessin | FPS | Écart max | `render()` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Desktop 1440×900, zoom 198, 244 357 routes | 59,5 s | 54,0 s | 4,28 s | 43 / 4 832 ms (max 161 ms) | 32 / 3 837 ms | 55,5 | 300 ms | 52 |
| Mobile 390×844, zoom 330, 92 816 routes | 13,9 s | 10,68 s | 1,97 s | 19 / 2 417 ms (max 182 ms) | 12 / 1 723 ms | 49,7 | 250 ms | 22 |

Causes relevées au profileur CPU :

- chaque frame de `live-layers.drawLayers` reprogrammait un rendu complet via
  `state.redraw = setTimeout(window.render, 16)`, et le `tick()` de `app.js`
  marquait la scène sale ; sur renderer logiciel, chaque `render()` coûte
  ~80–100 ms natifs (WebGL + décor complet) en plus des `stroke()` et
  `drawImage()` des lots ;
- les tranches WFS font ~23,7 Mo de JSON : `response.json()` global puis la
  normalisation de 30 000 objets en une fois produisaient les long tasks de
  chargement ;
- le relief/globe était donc redessiné à chaque frame de dessin alors que rien
  de la scène ne changeait.

## Changements

- `public/atlas/live-layers.js` :
  - boîte sale `job.dirty` cumulée par primitive réellement commitée dans
    `step()` (points, lignes, polygones, avec marge de ±2 px) ;
  - suppression du timer `state.redraw` : plus de `render()` complet par frame ;
  - `drawIncremental(ctx)` avance `step()` avec un budget de 8 ms par frame et
    copie seulement la zone sale de `job.canvas` vers l’overlay
    (`ctx.drawImage(source, sx, sy, sw, sh, x0, y0, w, h)`), en conservant
    l’alpha chaleur/cadastre ; le compteur `progress().drawn` reste exact ;
  - un seul rendu complet final, programmé par `requestAnimationFrame` via
    `ATLAS_REDRAW()`, remet l’ordre exact des couches après le dernier lot.
- `public/atlas/app.js` : dans `tick()`, quand seul le dessin live est en
  attente et que la scène n’est pas sale, `ATLAS_LIVE.drawIncremental(ctx)`
  remplace `render()` ; le rendu complet reste utilisé pour les vrais
  changements de scène.
- `public/atlas/wfs-flux.js` : lecture du JSON par tranches (budget 10 ms,
  `scheduler.yield()` ou `setTimeout(0)`) : repérage du tableau `features`,
  `JSON.parse` objet par objet dans la chaîne, métadonnées reconstruites par
  `slice`, puis normalisation `normalizeRecord` par tranches. Repli `.json()`
  conservé pour les réponses sans `.text()`.
- `index.html` : versions incrémentées (`live-layers.js?v=20261217b`,
  `wfs-flux.js?v=20261217a`, `app.js?v=20261217b`).

## Mesures après

Mêmes écrans, mêmes protocoles, aperçu local du commit de l’étape 37
(Playwright, profil `logiciel`, cache désactivé).

| Écran | Durée totale | Chargement | Dessin | Long tasks (total / max) | Long tasks dessin | FPS | Écart max | `render()` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Desktop 1440×900, zoom 198, 244 357 routes | 61,2 s | 59,4 s | 1,04 s | 2 / 175 ms (max 92 ms) | 1 / 83 ms | 58,3 | 217 ms | 2 |
| Mobile 390×844, zoom 330, 92 816 routes | 13,3 s | 11,84 s | 0,72 s | 2 / 199 ms (max 101 ms) | 0 / 0 ms | 54,9 | 200 ms | 2 |

- Totaux identiques : 244 357 routes desktop, 92 816 routes mobile ; 0 erreur
  console ; 44 px OK sur mobile (0 contrôle visible < 44 px, pas de débordement
  horizontal 390 px).
- Desktop : 57 appels `drawIncremental` (760 ms JS) remplacent 50 rendus
  complets ; le dessin passe de 4,28 s à 1,04 s et les long tasks de dessin de
  32 / 3 837 ms à 1 / 83 ms.
- Mobile : 22 appels `drawIncremental` (691 ms JS) ; le dessin passe de 1,97 s à
  0,72 s et les long tasks de dessin de 12 / 1 723 ms à 0.
- Les 2 long tasks restantes sont les deux rendus complets voulus (passage en
  mode réel au chargement, puis rétablissement de l’ordre des couches en fin de
  dessin), ~83–101 ms sur renderer logiciel ; aucun rendu complet n’a lieu
  pendant le dessin des routes.
- Le chargement desktop prend ~5 s de plus en temps mural (lecture JSON
  découpée, travail identique réparti), compensé par le dessin ; le mobile est
  plus rapide au total. Aucun pic > 101 ms, aucune coupe de routes.

## Tests

`tests/atlas-etape37-dessin-routes-fluide.test.mjs` : découpage en lots
(progression monotone, `done` à la fin, `drawn === total`), copie limitée à la
zone sale sans `clearRect` ni `render()` complet pendant les lots, rendu final
unique par `ATLAS_REDRAW`, lecture JSON WFS par tranches avec chaînes à
accolades et métadonnées complètes, versions des scripts dans `index.html`.
