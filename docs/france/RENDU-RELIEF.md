# Rendu fluide du globe et du relief (étape 36)

Le rendu du globe et de l’ombre du relief ne redessine plus à vide quand rien
ne change, et s’adapte au coût réel de l’appareil sans table par machine.

## Qualité adaptative (`public/atlas/render-quality.js`)

Chargé avant `tile-globe.js` et `app.js`, `window.ATLAS_QUALITY` expose un seul
profil de rendu, choisi par `AtlasRenderQuality.creer` :

- `logiciel` : WebGL absent ou renderer logiciel (`SwiftShader`, `llvmpipe`,
  `basic render`…). Anticrénelage non, grille DEM 512, pas d’ombre 3, tuiles
  `dpr` 1 / mosaïque 1536 / échelle 1,2, animation continue coupée.
- `mobile` : pointeur tactile (`pointer: coarse`). Anticrénelage oui, grille
  DEM 768, pas 2, tuiles 2048 / 2, animation à 50 ms.
- `gpu` : bureau accéléré. Profil inchangé : anticrénelage oui, grille DEM
  1024, pas 2, tuiles 3072 / 3, animation à 33 ms.

La boucle `tick()` d’`app.js` mesure l’écart réel entre deux images qui suit
une image rendue (le coût natif après `render()` est inclus). Cinq images de
plus de 50 ms (3 × budget 60 Hz) d’affilée font descendre d’un niveau
(`gpu` → `mobile` → `logiciel`), sans remonter pendant la session. Un GPU
rapide garde donc son profil complet. `prefers-reduced-motion` coupe
l’animation sans baisser le profil visuel.

## Ce qui ne redessine plus inutilement

- `cartography-integration.js` : `tick()` ne marque `dirty` que si
  `ATLAS_QUALITY.animation` est vraie ; plus de boucle `flows` à vide sur les
  profils sans animation (la 3D reste animée sur GPU).
- `terrain-dem.js` : l’ombre du relief est mise en cache par version, grille,
  caméra et pas (`state.overlayStats.builds/hits`). Les pixels de lumière sont
  gardés dans `state.pixels` : plus de `getImageData` 1024² à chaque render.
  Pendant un déplacement sur un profil sans animation, l’ombre attend le cadre
  posé. La grille et le pas suivent le profil (`state.grille`, `state.debug().pas`).
- `tile-globe.js` : plafonds de densité et de mosaïque selon le profil ; la clé
  d’`update` ne contient plus `Boolean(cam.moving)`, donc pas de repeint quand
  seul l’arrêt du mouvement change. Le niveau de qualité entre dans la clé pour
  repeindre à la bonne résolution après une baisse.
- `app.js` : contexte WebGL créé avec `antialias` du profil ; la boucle rAF
  appelle `ATLAS_QUALITY.observe(écart)` après une image rendue.

## Mesures avant / après (Playwright, cache désactivé)

Avant : site publié `8d7bc51f` (étape 33). Après : aperçu local du commit de
l’étape 36, même matériel virtualisé (renderer annoncé AMD, images réelles
~120 ms → profil `logiciel` après adaptation).

| Écran | Avant | Après |
| --- | --- | --- |
| Accueil globe, desktop 1440×900, 3 s | 26 rendus, 8,3 i/s, long tasks 26 / 3 158 ms (max 148 ms), écart max 150 ms | 0 rendu, 40,7 i/s, 0 long task, écart max 50 ms, moy 24,4 ms |
| Accueil globe, mobile 390×844, 3 s | 24 rendus, 7,7 i/s, long tasks 24 / 3 105 ms (max 160 ms), écart max 167 ms | 0 rendu, 41,7 i/s, 0 long task, écart max 67 ms, moy 23,8 ms |
| France 3D (46,6 N 2,4 E, zoom 28), desktop, 3 s | 17 rendus, `drawOverlay` 883 ms, long tasks 16 / 3 007 ms (max 220 ms), écart max 233 ms, moy 197 ms | 0 rendu, 0 long task, écart max 67 ms, moy 24,4 ms ; relief prêt grille 512, pas 3, ombre 1 calcul puis 1 cache |
| France 3D, mobile, 3 s | 22 rendus, `drawOverlay` 393 ms, long tasks 22 / 3 047 ms (max 181 ms), écart max 183 ms, moy 142 ms | 0 rendu, 0 long task, écart max 67 ms, moy 27,3 ms ; relief prêt grille 512, pas 3 |
| Routes Landes, desktop zoom 198 (`lat 44, lon -0,6`, 244 357 routes) | 59,8 s, long tasks 381 / 62 692 ms (max 322 ms), écart max 600 ms, moy 195 ms ; au repos 20 rendus, 19 long tasks (max 233 ms), écart max 267 ms | 60,2 s, long tasks 52 / 7 839 ms (max 259 ms), écart max 467 ms, moy 28,7 ms ; au repos 0 rendu, 2 long tasks résiduelles ≤ 128 ms juste après la fin (échantillon sans attente) |
| Routes Landes, mobile zoom 330 (`lat 44, lon -0,6`, 92 816 routes) | 15,7 s, long tasks 147 / 19 516 ms (max 321 ms), écart max 583 ms, moy 154 ms ; au repos 25 rendus, 24 long tasks (max 154 ms), écart max 167 ms | 14,8 s, long tasks 24 / 3 690 ms (max 245 ms), écart max 300 ms, moy 30,8 ms ; au repos 0 rendu, 0 long task, écart max 67 ms ; 26 contrôles visibles ≥ 44 px, 0 petit, pas de débordement |

Le rendu reste identique sur GPU (profil `gpu` inchangé) ; sur renderer
logiciel ou appareil lent, la baisse de grille/sombre et la fin de l’animation
continue suppriment l’occupation du thread au repos.

## Tests

`tests/atlas-etape36-rendu-relief.test.mjs` : classification renderer/pointeur,
profils, descente après cinq images lentes, `tick()` sans animation, cache et
réemploi des pixels de l’ombre, plafonds de tuiles, absence de repeint au
changement de `moving`, ordre des scripts et versions dans `index.html` /
`boot-deferred.js`.
