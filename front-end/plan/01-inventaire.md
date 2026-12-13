# 01 — Inventaire fonctionnel du front end ATLAS

Base : `main` = `b48422ab`. Mesures faites sur le dépôt, chemins réels.

## Ce qu'est cette application

Une seule page : `index.html`, qui charge `/src/main.js` (Vue 3.5.44, Pinia).
Cette page porte 13 hôtes `<div data-gev-view>` ; 9 de ces hôtes montent une île React (`front/pages/*/monter.tsx`).
Quatre pages React vivent à côté : `/nautique.html`, `/statut/`, `/sources/`, `/rendus/`.
`src/front` dépend de l'état Vue : 20 fichiers `.tsx` lisent `src/ui/stores` ou `src/ui/vueRuntime` (`grep -rlE "ui/(stores|vueRuntime)" src/front --include='*.tsx' | wc -l`), dont 16 magasins Pinia.
Il n'y a donc pas deux applications : il y a une application Vue qui contient des îlots React, plus quatre pages React séparées.

## Les fonctions

35 fonctions réelles. `État` : fonctionne / partiel / mort / absent. `Test` : fichier qui monte le composant, ou `non`.

### A. Coquille — atteindre l'écran

| # | Fonction | Code | État | Test |
|---|---|---|---|---|
| 1 | Chercher un lieu et y aller | `src/ui/locationSearch.js`, `front/molecules/dock/panneau-lieu.tsx` | fonctionne | `locationSearch.test.mjs` |
| 2 | Se déplacer en vue cockpit (avion, navire, satellite) | `src/ui/views/CockpitView.vue:1-277` | fonctionne | `cockpitInstruments.test.mjs` |
| 3 | Changer de style de vision du cockpit | `CockpitView.vue:196-210` | fonctionne | `cockpitOrbitalView.test.mjs` |
| 4 | Sortir du cockpit et revenir au globe | `CockpitView.vue:258-272` | fonctionne | `globeActions.test.mjs` |
| 5 | Ouvrir et fermer les panneaux par le rail | `src/ui/views/PanelRailView.vue`, `panelRailCatalog.js` | fonctionne | `panelRails.test.mjs` |
| 6 | Lire la palette de commandes ⌘K | `src/ui/views/panels/CommandPalette.vue` | fonctionne | modèle seul : `commandPalette/model.test.mjs` |
| 7 | Changer la langue et le style visuel | `src/ui/views/SceneChromeView.vue`, îlot `front/pages/coquille` | fonctionne | `localePickerView.test.mjs` |

### B. Données — couches, sources, marques

| # | Fonction | Code | État | Test |
|---|---|---|---|---|
| 8 | Activer et couper une couche | `src/ui/layers.js`, `layerPanel/LayerRows.vue` | fonctionne | `layerPanel.test.mjs` |
| 9 | Lier une source live à une couche | `src/ui/views/panels/SourcesLinkPanel.vue`, `flyToDataSource.js` | partiel | `flyToDataSource.test.mjs` |
| 10 | Chercher, filtrer et poser une couche | `front/organisms/recherche/recherche-couches.tsx` (625 l.) | fonctionne | non |
| 11 | Lire le catalogue des sources | `front/pages/sources-page.tsx`, `organisms/sources/*` | fonctionne | `mechanics/sources/lignes.test.mjs` |
| 12 | Qualifier une zone ou un lieu | **absent du code**. Les seules occurrences de `qualif` hors `node_modules` sont `qualified`, un statut de prospect (`views/panels/agentPanelLogic.js:161`), `qualifiesAsFocusable` (`overlayRuntime.js:57`), une classe CSS (`views/panels/CockpitContext.vue:49`) et un commentaire (`layerPanel.js:176`). Aucun objet de qualification, aucun document justificatif | absent | — |
| 13 | Interroger un catalogue CKAN | `src/ui/views/AdminConnectionsView.vue` : CKAN n'apparaît que là | partiel | `adminConnectionsView.test.mjs` |
| 14 | Annoter l'écran | `src/ui/views/panels/ScreenAnnotations.vue`, `stores/screenAnnotations.js` | fonctionne | `src/annotations/*` (5 fichiers) |
| 15 | Dessiner des marques | `views/panels/DrawControls.vue`, `DrawMarkList.vue` | fonctionne | `DrawMarkList.test.mjs` |
| 16 | Importer un GeoJSON | `views/panels/GeoImport.vue`, îlot `front/pages/geo-import` | fonctionne | `geoFileImport.test.mjs` |
| 17 | Enregistrer la session | `src/ui/recordingControls.js`, `stores/recording.js` | non prouvé : aucun test | non |
| 18 | Rejouer une mission | `views/panels/MissionReplayOverlay.vue`, `stores/missionReplay.js` | partiel : l'overlay est monté, le sélecteur de mission est mort | `launches/replay*.test.mjs` |
| 19 | Créer, jouer et exporter une scène | `LayerPanelsView.vue:94-131`, `stores/scenes.js` | fonctionne | `sceneControls.test.mjs` |
| 20 | Partager un lien de scène | `src/ui/sceneSharing.js` | fonctionne | `shareLinks.test.mjs` |

### C. Écoute et observation

| # | Fonction | Code | État | Test |
|---|---|---|---|---|
| 21 | Écouter la radio Internet | vivant : `CockpitUtilityControls.vue:64-82`. mort : `views/panels/RadioPanel.vue`, `RadioTuner.vue` | partiel : 1 entrée vivante, 2 mortes | `radioPanel.test.mjs` teste le mort |
| 22 | Écouter un SDR local | mort : `views/panels/SdrCard.vue` n'est importé que par `RadioPanel.vue` ; `front/.../sdr-carte.tsx` (261 l.) existe, point d'entrée non prouvé | mort | `sdrCardActions.test.mjs` teste le mort |
| 23 | Parler à la voix | vivant : `front/organisms/dock/controle-voix.tsx` (462 l.). mort : `views/panels/VoiceControl.vue`, importé seulement par `src/testSupport/voiceView.mjs` | fonctionne par React ; la version Vue est morte | 8 tests `src/voice/*` montent le composant mort |
| 24 | Regarder une caméra CCTV | `views/panels/CctvPanel.vue`, îlot `front/pages/cctv` | fonctionne | `cctvPanel.test.mjs` |
| 25 | Passer en vue rue | `views/panels/StreetLevelPanel.vue`, îlot `front/pages/street-level` | fonctionne | `streetLevelControls.test.mjs` |
| 26 | Lire les flux monde | `views/panels/WorldFeedsPanel.vue`, îlot `front/pages/world-feeds` | fonctionne | non |
| 27 | Lire la timeline mondiale | `src/ui/views/panels/WorldTimeline.vue` (355 l.) | fonctionne | `WorldTimeline.test.mjs` |
| 28 | Comparer deux imageries côte à côte | `ImagerySplitView.vue`, `imagerySplit.js` | fonctionne | `imagerySplit.test.mjs` |
| 29 | Lire météo, actualités, imagerie récente | `src/ui/weather/`, `src/ui/news/`, `src/ui/recentImagery/`, tiroirs `front/organisms/rails/rail-contexte.tsx` | fonctionne | `railScrollers.test.mjs` |

### D. Commerce, agents, 3D

| # | Fonction | Code | État | Test |
|---|---|---|---|---|
| 30 | Lire l'offre commerciale | `views/panels/OfferPanel.vue`, îlot `front/pages/offre`, `lib/offre.ts` | fonctionne | non |
| 31 | Chatter avec l'agent d'affaires | `views/BusinessChatView.vue`, `front/organisms/chat/console-intel.tsx` (823 l.) | fonctionne | `businessChatView.test.mjs` |
| 32 | Régler le fournisseur (clé, modèle) | `src/ui/views/ProviderSettingsView.vue` | fonctionne | `providerSettings.test.mjs` |
| 33 | Choisir une faction | `views/panels/FactionsPanel.vue` (461 l.) | fonctionne | non |
| 34 | Ouvrir l'atelier steward | `views/StewardView.vue` (1 632 l.), atteint par le seul bouton `atelier` de `FactionsPanel.vue:220` | partiel : un seul point d'entrée, sans libellé | non |
| 35 | Voir un modèle Revit en 3D | `views/RevitView.vue` (750 l.), `src/ui/revit3d/*` | fonctionne | géométrie testée, la vue ne l'est pas |

## Les fonctions mortes

Trois familles meurent entièrement, faute de point d'entrée.

- Radio de rail : `RadioPanel.vue` (158 l.) n'a aucun parent. Il entraîne `RadioTuner.vue` (90 l.) et `SdrCard.vue` (72 l.). Écouter un SDR n'existe donc nulle part.
- Voix en Vue : `VoiceControl.vue` n'est importé que par un fichier de test. La fonction survit par l'îlot React du dock.
- Boutons du globe : `GlobeActions.vue` n'a aucun parent, ce qui rend `GlobeCompass.vue` inatteignable.

Le reste des morts est du code sans appelant : 16 composants dans `views/panels` et `cctv`, et les 17 fichiers de `src/ui/bibliotheque/`. Total : 33 `.vue`, 5 787 lignes, dont `AgentOpsPanel.vue` (2 120 l., le plus gros fichier Vue du dépôt).

Un contrôle existe deux fois sous le même identifiant : `PhoneTabBar.vue:19` (mort) et `front/molecules/dock/barre-onglets-telephone.tsx:31` (vivant), tous deux `id="mobile-tab-bar"`.

**14 fichiers de test au moins protègent des composants invisibles** : `radioPanel.test.mjs`, `radioTuner.test.mjs`, `sdrCardActions.test.mjs`, `cctvPicker.test.mjs`, les 8 de `src/voice/`, plus `sceneSurfaces.test.mjs` et `safeFrameView.test.mjs`. Ils passent au vert. L'utilisateur ne voit rien.

## 390 px

**10 fonctions sur 35 sont atteignables à 390 px, soit 28 %.**

Preuve : un seul palier, `MOBILE_SHELL_MEDIA_QUERY = '(max-width: 720px)'` (`src/ui/mobileShell.js:22`). Aucun point de bascule à 390 px : la valeur n'apparaît que dans deux déclarations (`legacy.css:309`, `bhote-koshi.css:123`) et dans des commentaires. Une seule règle approche, `@media (max-width: 380px)`, deux fois.

Atteignables : 1 recherche de lieu, 8 couches, 9 lien source, 15 dessin, 16 import GeoJSON, 19 scène, 20 partage, 24 CCTV, 25 vue rue, 29 météo et actualités. Le mode cockpit plein écran (`body.mobile-shell.cockpit-mode`, `mobile-shell.css:584-592`) ajoute 2, 3 et 4 en lecture seule, sans panneau.

Inatteignables : 5, 6, 7, 10, 11, 12, 13, 14, 17, 18, 21, 22, 23, 26, 27, 28, 30, 31, 32, 33, 34, 35. Vingt-deux fonctions, dont le chat d'affaires, l'offre, les réglages de fournisseur et Revit.

Quatre feuilles ouvrent quatre feuilles mobiles (`mobileShell.js:39`, `MOBILE_SHEET_PANELS`). Deux sources de vérité se contredisent : le JS annonce 4 panneaux dans l'onglet `layers`, `mobile-shell.css:251-281` en affiche 6 autres. `world-feeds-panel` est ouvert par le JS et aucune règle CSS ne l'affiche : la fonction 26 est probablement invisible sur téléphone.
`placeChrome()` (`mobileShell.js:200-225`) écrit des `style.top/right/left` en pixels mesurés. Ce n'est pas de la grille, c'est du positionnement impératif.

14 panneaux sont réellement affichés à 390 px : `data-panel`, `live-sources-panel`, `agent-ops-panel`, `utilities-panel`, `scene-panel`, `cctv-panel`, `street-level-panel`, `global-context-panel`, `weather-panel`, `news-panel`, `recent-imagery-panel`, `pp-toggles`, `location-bar`, `control-panel`.
Ni le cockpit, ni la palette, ni les réglages de fournisseur n'ont de feuille mobile.

## Ordre de grandeur

| État | Fonctions |
|---|---|
| fonctionne | 27 |
| partiel | 5 (9, 13, 18, 21, 34) |
| mort | 1 (22) |
| non prouvé | 1 (17) |
| absent du code | 1 (12) |

Six fonctions vivantes n'ont aucun test : 10 recherche de couches, 17 enregistrement, 26 flux monde, 30 offre, 33 factions, 34 steward.
Trois fonctions ont un test qui ne couvre que du code mort : 21 radio, 22 SDR, 23 voix en Vue.

## Les panneaux derrière les fonctions

61 panneaux recensés, en sept familles.

| Famille | Nombre | Où | Entrée |
|---|---|---|---|
| Rail de couches | 10 | `LayerPanelsView.vue:57-131` | `panelRailCatalog.js` |
| Tiroirs de contexte | 4 | `front/organisms/rails/rail-contexte.tsx` | rail droit |
| Îlots métier | 9 | `front/pages/*/monter.tsx` | vues Vue hôtes |
| Ateliers plein écran | 7 | cockpit, revit, steward, faction-theater, admin-connections, provider-settings, welcome | bouton ouvreur |
| Modales | 3 | `CommandPalette.vue`, `SceneDialog`, `overlay-layer.css` | ⌘K, action |
| Sous-panneaux | 5 | `CockpitUtilityControls.vue`, `BhoteKoshiPanel.vue`, `AwarenessPanel.vue` | parent |
| Morts | 33 `.vue` | voir plus haut | aucun |

`live-sources-panel` n'a pas d'entrée dans `panelRailCatalog.js` : il n'a pas d'icône de rail.
Un seul panneau sur 61 est déclaré `shadcn-scope` : `front/organisms/recherche/recherche-couches.tsx:261`. Les autres îlots héritent du thème apple.

## Ce que cet inventaire ne mesure pas

Le poids du paquet servi et le temps de première peinture : le paquet Vue n'a pas été bâti pour cet inventaire.
Le rendu réel à 390 px : les preuves viennent des feuilles et du JS mobile, pas d'une capture.
La visibilité de `world-feeds-panel` sur téléphone : le JS l'ouvre, aucune règle CSS ne l'affiche, la capture manque.
Le nombre de cas dans la suite complète : 11 876 cas déclarés par comptage, non exécutés ici.

## Écarts avec le brief de Jules

- « Deux applications en parallèle » : mesuré une application Vue avec 9 îlots React, plus 4 pages React. Le problème est l'imbrication, pas la coexistence.
- « Trois feuilles définissent la même grille » : mesuré `app-grid.css` seule autorité de `#app-shell`. Le conflit est `theme/apple/legacy.css`, 1 906 lignes et 819 `!important`, qui la combat.
- « 14 489 tests » : mesuré 1 317 fichiers, 11 876 cas dans `src`, 163 fichiers dans `src/ui`, 15 dans `src/front`. 14 489 n'est pas reproductible.
- « 84 feuilles de style » : mesuré 94 sous `src`, dont 82 sous `src/ui/styles`. 44 101 lignes, 230 Kio gzip, une seule `<link>` bloquante (`index.html:27`).
- « Thème apple de 19 fichiers » : mesuré 18 fichiers dans `src/ui/styles/theme/apple/`, plus l'index `apple.css`.
- « Aucun composant vraiment bien fait » : mesuré 7 primitives mortes sur 20 côté Vue, 1 morte sur 12 côté shadcn (`dialog.tsx`, 0 importateur), 241 `<button>` bruts côté Vue et 115 côté React contre 60 `<UiButton>` (`grep -ro '<button' src/ui --include='*.vue' | wc -l`).
