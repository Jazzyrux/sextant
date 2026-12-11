# Relevé de la coquille — page principale

Ce relevé est le contrat du lot 2 : la coquille React + shadcn doit rendre ces
mesures, ou mieux. Les nombres viennent du site publié, pas d'une maquette.

## Méthode

| Point          | Valeur                                                                                 |
| -------------- | -------------------------------------------------------------------------------------- |
| URL            | `https://sextant-application-wgbp6l.freebuff.site`                                      |
| `main` mesuré  | `7b84be54` (2026-12-11)                                                                |
| Fenêtres       | 1440 × 900 et 390 × 844, `devicePixelRatio` 1                                          |
| Mesure         | `getBoundingClientRect()` + `getComputedStyle()` sur l'élément, page stabilisée 1,5 s  |
| Captures       | `docs/captures/avant-1440.png`, `avant-390.png`, `avant-1440-propre.png`               |
| Service worker | désenregistré pour la pose : le cache `sextant-shell-v2` servi par le site bloque le rechargement (`/assets/index-*.js` en `net::ERR_FAILED`) |

Le globe ne bouge pas : `#cesiumContainer` fait 1440 × 900 à 1440 × 900 et
390 × 844 à 390 × 844. Aucune mesure de coquille ne le recouvre en permanence :
la couche `#intel-hud` (z-index 2) ne dessine que des bords.

## 1. Éléments mesurés

| Élément                  | Sélecteur               | 1440 × 900 (x, y, w, h) | 390 × 844 (x, y, w, h)   | Comportement                                                                   | Fichier qui le produit            |
| ------------------------ | ----------------------- | ----------------------- | ------------------------ | ------------------------------------------------------------------------------ | --------------------------------- |
| Barre de chat            | `#business-chat`        | 360, 14, 720, 117       | 8, 8, 374, 113           | Formulaire fixe, z 150 ; une question part sur Entrée                          | `src/ui/views/BusinessChatView.vue` |
| Cadre de la barre        | `.bc-bar`               | 361, 15, 718, 115       | 9, 9, 372, 111           | Rayon 20 px, fond `rgba(255,255,255,.78)`                                      | idem                              |
| Champ de saisie          | `#business-chat input`  | 414, 22, 604, 44        | 36, 14, 286, 44          | 44 px de haut ; 12,5 px de texte au bureau, 11,5 px au téléphone               | idem                              |
| Bouton d'envoi           | `.bc-send`              | 1026, 22, 44, 44        | 330, 14, 44, 44          | 44 × 44, rayon 9 px, `rgb(0,113,227)`                                          | idem                              |
| Rangée d'actions         | `.ui-bar__actions`      | 374, 74, 696, 49        | 16, 66, 358, 49          | Agents, Intelligence, Extensions ; chaque cible 44 px de haut                  | idem                              |
| Barre de titre           | `#title-bar`            | 20, 20, 180, 72         | 12, 12, 51, 43           | Logo, SEXTANT, sous-titre ; au téléphone le mot et le sous-titre disparaissent | `src/ui/views/SceneChromeView.vue` |
| Indicateur de style      | `#style-indicator`      | 1299, 20, 121, 51       | affiché : non (0 × 0)    | ACTIVE STYLE + nom du style courant                                            | idem                              |
| Actions du globe         | `#top-center-actions`   | 594, 138, 252, 44       | 128, 128, 252, 44        | 5 boutons ronds 44 × 44 : effacer, partager, incliner, nord, recentrer          | `src/ui/views/panels/GlobeActions.vue` |
| Puce trafic              | `#traffic-sync-chip`    | 651, 186, 138, 28       | 126, 176, 138, 28        | Apparaît pendant une synchro route, rayon 999 px                               | `SceneChromeView.vue` (store `status`) |
| Puce caméras             | `#cctv-sync-chip`       | 645, 222, 151, 30       | 120, 212, 151, 30        | Apparaît pendant un chargement d'images                                        | idem                              |
| Dock                     | `#command-dock`         | 495, 810, 450, 72       | 120, 676, 150, 90        | Rayon 26 px au bureau, pilule 999 px au téléphone ; z 145                      | `src/ui/views/CommandDockView.vue` |
| Tiroir de lieu           | `#location-bar`         | 504, 819, 128, 54       | affiché : non            | Se déplie en ville/repère, recherche                                           | idem                              |
| Commande vocale          | `#gev-voice-control`    | 642, 819, 156, 54       | 127, 683, 136, 76        | Bouton micro 72 × 44 (64 × 44 au téléphone) + bouton CHAT 48 × 51 (44 × 44)    | idem                              |
| Presets visuels          | `#control-panel`        | 808, 819, 128, 54       | affiché : non            | Tiroir replié, rayon 18 px                                                     | idem                              |
| Rail gauche              | `#left-panel-stack`     | 100, 296, 360 × 0 (rail 46 × 394 à x 52) | affiché : non | 8 entrées de 44 × 44 : données, sources, monde, utilitaires, agents, factions, offre, authoring | `src/ui/views/LayerPanelsView.vue` |
| Panneau gauche ouvert    | `#data-panel`           | 100, 296, 280 × 410     | non mesuré (masqué)      | Un panneau par côté, 280 px de large, même y que le rail                       | `src/ui/views/LayerPanelsView.vue` |
| Rail droit (contexte)    | `.gev-panel-rail--right` / `#right-context-rail` | 1342, 296, 46 × 202 (conteneur 330 × 272 à x 1010) | affiché : non | 4 entrées de 44 × 44 : affichage, caméras, street level, contexte | `src/ui/views/ContextView.vue` |
| Panneau contexte ouvert  | `#global-context-panel` | 330 × 272, rayon du panneau | non mesuré           | S'ouvre à droite du rail, une seule fois par côté                              | idem                              |
| Barre d'onglets téléphone | `#mobile-tab-bar`      | affichée : non         | 0, 786, 390, 58          | 5 onglets de 76 × 57 : couches, caméras, contexte, recherche, plus ; z 170     | `src/ui/views/panels/PhoneTabBar.vue` |
| Actions de coin          | `#corner-actions`       | 1352, 842, 74, 44       | 336, 180, 44, 44         | Réglages des fournisseurs (roue dentée)                                        | `src/ui/views/ProviderSettingsView.vue` |
| Mention Cesium           | `#cesium-credits`       | 22, 774, 368, 30        | 12, 638, 370, 30         | Two links: Powered by Esri, Data attribution ; rayon 12 px                     | `src/creditAttribution.js`         |
| Mission Control          | `#first-run-launcher`   | 448, 204, 544, 492      | 16, sous les actions, 358 × 443 | Carte de premier lancement : 4 choix, interrupteur, DISMISS, Échap        | `src/ui/views/WelcomeView.vue`     |
| Lanceur 3D Revit         | `.revit-lanceur`        | 12, 730, 104, 44        | affiché : non            | Pilule, z 60                                                                   | `src/ui/views/RevitView.vue`       |
| Pastille orbite          | `#orbit-indicator`      | 1337, 70, 67, 18        | 287, 70, 67, 18          | Téléportée dans `body`, apparaît avec une orbite                               | `SceneChromeView.vue`              |
| Puce de scène            | `#scene-runtime`        | 705, 34, 30, 14         | 180, 16, 30, 14          | Nom court du runtime de scène, rayon 999 px                                    | `src/ui/views/ContextView.vue`     |
| Toast                    | `#toast`                | 703, 800, 34, 20        | 178, 744, 34, 20         | Un message, `aria-live`, z 13000                                               | `SceneChromeView.vue`              |
| HUD                      | `#intel-hud`            | 0, 0, 1440, 900         | 0, 0, 390, 844           | Cadres et bords seulement, z 2 ; il ne masque pas le globe                     | `src/ui/views/IntelHudView.vue`    |

## 2. Cibles de 44 px

Mesure à 1440 × 900 sur tous les `button`, `[role=button]`, `input` et
`a[href]` visibles : 459 boutons, 12 cibles sous 44 px.

| Cible                                   | Taille  | Verdict                                                    |
| --------------------------------------- | ------- | ---------------------------------------------------------- |
| `.bc-send`, `.ui-bar__action`, boutons du globe, items de rail, onglets | 44 × 44 | conforme |
| `#gev-voice-button`                     | 72 × 44 | conforme                                                   |
| `#mobile-tab-bar .mobile-tab`           | 76 × 57 | conforme (téléphone)                                       |
| `#first-run-launcher .first-run-dismiss` | 87 × 12 | **non conforme** : lien texte sans cible de 44 px          |
| `.cesium-credit-expand-link`, lien Esri | 95 × 12 | **non conforme** : mention imposée par Cesium              |
| `a` sans classe dans la mention         | 146 × 12 | non conforme : même mention                                |
| Panneau street level : `OFF`, fournisseurs, `ALL`, `360°`, `FLAT` | 30 à 48 × 24 à 30 | **non conforme** : le panneau est en vieux CSS, lot 3 |

Le lot 2 garde 44 × 44 partout dans la coquille. Le lot 3 reprend le panneau
street level.

## 3. Écarts constatés sur l'état actuel

1. `3D Revit` (12 → 116, y 730 → 774) touche la mention de crédits (y 774) et
   passe sous le texte du HUD. Marge : 0 px.
2. Deux surfaces occupent le même coin bas-gauche : `3D Revit` et
   `ADMIN · CONNEXIONS` (13, 843, 212 × 44), sous la mention Cesium.
3. `#corner-actions` et `#locale-picker` partagent exactement le rectangle
   1352, 842, 74 × 44 : les réglages passent sous le sélecteur de langue.
4. La barre de chat s'arrête à 7 px des actions du globe (131 → 138) et son
   cadre est un second rectangle dans le premier (718 × 115 dans 720 × 117).
5. Au téléphone, le dock est une pilule 150 × 90 dont le contenu fait 136 × 76 :
   la grille de 5 colonnes du CSS de bureau reste dans un rayon 999 px.
6. Le rechargement du site servi échoue : `/assets/index-D0OdGyj8.js` répond
   200 à `curl` et `net::ERR_FAILED` dans le navigateur, à cause du cache
   `sextant-shell-v2`. Ce n'est pas la coquille ; c'est noté pour le chat qui
   tient le service worker.

## 4. Contrat du lot 2

La coquille React remplace `index.html` + `src/main.js` + les vues Vue pour la
partie interface. Elle doit :

- rendre les rectangles du tableau 1 à ±2 px, aux deux largeurs, et ne jamais
  descendre sous 44 px pour une cible ;
- corriger les écarts 1 à 5 en gardant les mêmes points d'ancrage (les mêmes
  bords, les mêmes rayons, les mêmes surfaces) ;
- laisser `src/app/scene.js`, `src/app/layers/` et `src/data/` intacts, ainsi
  que les empreintes `a676d41d`, `18f06a8d`, `ec402c0f` et les tests de
  démarrage de caméra ;
- reprendre les jetons de `src/front/index.css` : `--radius: .75rem`, surfaces
  `background`/`card`, ombre de panneau, `front-target` à 44 px ;
- donner les captures avant/après aux deux largeurs dans `docs/captures/`.

## 5. Corrections du relevé (lot 2a)

Trois « écarts » du relevé n'en sont pas, vérifiés dans le code :

| Relevé | Réalité |
| --- | --- |
| lien DISMISS mesuré 87 × 12 | `.first-run-dismiss::before` dessine une cible de 44 px de haut ; la boîte visible fait 12 px. Pas une faute. |
| `#corner-actions` et `#locale-picker` au même rectangle | Le sélecteur de langue est un enfant de la rangée. Pas un chevauchement. |
| dock téléphone 150 × 90, rayon 999 px | C'est le conteneur ; la pilule est dessinée par le thème Apple. Pas un défaut. |

Deux écarts réels corrigés, mesurés sur le build local à 1440 × 900 :

| Élément | Avant | Après |
| --- | --- | --- |
| `.revit-lanceur` | 12, 730, 104, 44 — bord bas 774 = haut de la mention | 12, 722, 104, 44 — 8 px d'écart |
| `#top-center-actions` | 594, 138, 252, 44 — 7 px sous la barre | 594, 142, 252, 44 — 12 px |

Une faute de cible corrigée : `#street-level-panel` — `OFF` 48 × 30, puces fournisseurs 30 px, segments 24 px → `min-height: 44px` sur chaque bouton du panneau.

## 6. Ce qui bloque la coquille React

Le lot 2a n'a pas livré la coquille React. Trois faits, mesurés dans l'arbre :

1. `SceneChromeView.vue` ne rend pas que la coquille : il rend `#cesiumContainer`, les deux toiles d'overlay et neuf téléportations (anneau céleste, annotations, direction, découpe d'imagerie, data packs, interactions de scène, marqueur de vent, rejeu de mission, timeline). Retirer la vue retire le conteneur du globe.
2. `BusinessChatView.vue` porte deux consoles entières : `PlatformPanel` (261 lignes) et `IntelPanel` (907 lignes). La barre ne peut pas partir seule.
3. `npm test` ne charge que les `.vue` (`build/registerVue.js`). Aucun test Node ne peut importer un `.tsx` : porter une vue en React, c'est perdre son test (`firstRunLauncherView.test.mjs`, 190 lignes de comportement) ou le réécrire en navigateur.

Le découpage qui marche, pour le lot 2b : sortir de `SceneChromeView` les téléportations dans un composant `SceneSurfaces.vue` qui reste monté, puis remplacer la coquille seule ; faire de même pour la barre de chat, dont le fil et les deux consoles restent une île Vue jusqu'au lot 3.
