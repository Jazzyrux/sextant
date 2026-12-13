# 03 — Remaniement du front end ATLAS

Base mesurée : `main` = `b48422ab`. Décision d'entrée : document 02.

## La décision qui commande ce plan

Vue reste le seul moteur de rendu. React sort du dépôt. shadcn ne garde pas son code : il garde l'anatomie des 18 primitives.
Le nombre qui tranche : sortir React réécrit 13 829 lignes `.tsx` et **zéro** test ; sortir Vue réécrit ≈ 15 500 lignes `.vue` et **163** fichiers de test (`src/ui/*.test.mjs`).
Tout ce qui suit en découle : un arbre npm, une grille, 18 primitives, 8 zones.

## Les régions de l'écran

Huit zones nommées. Une zone a une géométrie écrite une fois, dans un seul fichier.

| Zone | Géométrie | Contenu | Ce qu'elle remplace |
|---|---|---|---|
| `status` | 40 px + `safe-area-top` | titre, pastilles d'état, indicateur de style | `title-bar`, `status-chips`, `style-indicator` |
| `chat` | 56 px, repliable à 0 | prompt d'affaires | `business-chat` |
| `actions` | colonne 56 px | rail d'icônes, 1 entrée par famille, 8 au plus | `top-center-actions`, `corner-actions` |
| `left` | 360 px | couches, sources, outils, auteur — **un** panneau ouvert | `left-panel-stack` |
| `globe` | le reste, jamais une cellule | Cesium, plan de fond, HUD | zone `globe` |
| `right` | 320 px | contexte, météo, actualités, imagerie, rue, CCTV | `right-context-rail` (hors grille aujourd'hui) |
| `dock` | 64 px | lieu, presets, voix, recherche | `command-dock` + `layer-search` |
| `sheet` + `tabs` | 0 px ≥ 768 ; plein écran < 768 | 4 onglets : chercher, couches, contexte, plus — l'onglet « chercher » porte la recherche sous 768 | `mobile-tab-bar` + feuilles |

```
┌────────────────────────── ≥ 1200 px ────────────────────────┐
│ status      titre · pastilles · style · runtime        40px │
├────┬──────────┬─────────────────────────┬───────────────────┤
│    │  left    │  chat                   │                   │
│ ac │  360     ├─────────────────────────┤  right    320     │
│ ti │  couches │                         │  contexte         │
│ on │  sources │   globe (plan Cesium)   │  météo · news     │
│ s  │  outils  │                         │  imagerie · rue   │
│ 56 │          │                         │                   │
├────┴──────────┴─────────────────────────┴───────────────────┤
│ dock        lieu · presets · voix                        64px│
└─────────────────────────────────────────────────────────────┘
  sheet + tabs : 0 px dès 768 ; plein écran sous 768.
```

`overlay` (dialogues, palette ⌘K) reste hors grille : seule couche au-dessus, `--z-dialog: 2` (`z-layers.css`, gardé par `scripts/check-z-layers.mjs`).

## La grille unique

Fichier cible : **`src/ui/styles/layers/30-shell.css`**, 160 lignes au plus.
Il déclare `#app-shell` une fois par palier. Quatre paliers, quatre blocs.

| Palier | `grid-template-columns` | `grid-template-rows` | `grid-template-areas` |
|---|---|---|---|
| base (≥ 1200) | `56px 360px minmax(0,1fr) 320px` | `40px 56px minmax(0,1fr) 64px` | `status` / `actions left chat right` / `actions left globe right` / `dock` |
| tablette 768–1199 | `56px 300px minmax(0,1fr)` | `40px 56px minmax(0,1fr) 64px` | `status` / `actions chat chat` / `actions left globe` / `dock` |
| téléphone ≤ 767 | `minmax(0,1fr)` | `40px minmax(0,1fr) 0 108px calc(70px + safe)` | `status` / `globe` / `sheet` / `dock` / `tabs` |
| téléphone, feuille ouverte | idem | `40px minmax(0,1fr) minmax(0,38dvh) 108px calc(70px + safe)` | idem, `sheet` prend `38dvh` |

Règles que la feuille doit tenir, sans exception :

1. 0 `!important`.
2. 0 sélecteur d'id hors `#app-shell` et `#cesiumContainer`.
3. 0 `position: fixed` hors `overlay`. Les rails sont des zones, jamais des calques posés à la main.
4. 1 palier, 1 déclaration. Un palier ne redéclare jamais une zone déjà écrite.
5. `320px` et `360px` sont des jetons (`--rail-width`, `--rail-right-width`), pas des nombres.
6. `mobile-shell.js:14` passe de `(max-width: 720px)` à `(max-width: 767px)` : un seul point de bascule dans tout le dépôt.
7. `layoutGrid.test.mjs` garde son contrat et vise `30-shell.css` : zone rectangulaire, une surface par zone, aucune zone vide.

| Fichier remplacé | Lignes | `!important` | Sort |
|---|---|---|---|
| `src/ui/styles/app-grid.css` | 844 | 379 | supprimé, remplacé par `30-shell.css` |
| `src/ui/styles/mobile-shell.css` | 685 | 12 | supprimé, devient la zone `sheet` |
| `src/ui/styles/theme/apple/legacy.css` | 1 906 | 819 | supprimé en dernier (étape 5) |

## Les jetons

Fichier cible : **`src/ui/styles/layers/10-tokens.css`**. Il remplace `styles/tokens.css` (125 l.) et `theme/apple/tokens.css` (168 l., 107 déclarations).
84 jetons, onze familles. Une famille par ligne de tableau ci-dessous.

| Famille | Nombre | Exemple |
|---|---|---|
| surface | 14 | `--surface-panel`, `--surface-rail`, `--surface-glass` |
| texte | 8 | `--text-primary`, `--text-muted` |
| trait | 6 | `--line-hairline`, `--line-focus` |
| espace | 11 | `--space-0` … `--space-10`, pas de 4 pt |
| rayon | 7 | `--radius-control: 12px`, `--radius-dialog: 22px` |
| type | 12 | `--type-size-caption: 11px` … `--type-size-display: 34px` |
| mouvement | 4 | `--motion-fast: 180ms` |
| cible | 3 | `--target-touch: 44px` |
| élévation | 5 | `--elev-1` … `--elev-5` |
| z | 3 | `--z-grid: 0`, `--z-transient: 1`, `--z-dialog: 2` |
| géométrie | 11 | `--rail-width`, `--rail-right-width`, `--dock-height`, `--status-height` |
| **total** | **84** | |

Trois règles tuent la dette de jetons :

1. Les 28 variables déclarées et jamais lues (`352` déclarées, `324` lues) disparaissent, pas une de plus.
2. Les 2 285 couleurs en dur (741 hex + 1 544 `rgb`/`rgba`, `grep -roE '#[0-9a-fA-F]{3,8}\b' src/ui/styles | wc -l` puis `grep -roE 'rgba?\(' src/ui/styles | wc -l`) passent en jetons, feuille par feuille, dans le même commit que la feuille réécrite.
3. Les 6 364 valeurs `px` de géométrie (`grep -roE '\b[0-9]{1,4}px' src/ui/styles | wc -l`) deviennent des jetons d'espace ou de rayon ; les `px` de bordure restent (`1px`).

Quatre règles stylelint rendent la cible exécutable. Aujourd'hui elles ne couvrent que `src/ui/kit/**`.

| Règle | Aujourd'hui | Cible |
|---|---|---|
| `declaration-no-important` | `kit/**` seul | toute la couche de style |
| `color-no-hex` | `kit/**` seul | toute la couche de style |
| `selector-max-id: 0` | `kit/**` seul | toute la couche de style |
| `no-duplicate-selectors` | `null` (doublons légaux) | `true` |

`lint:css` doit couvrir la couche entière, en CI : aujourd'hui il couvre 11 feuilles sur 94, sans étape CI.

## Les primitives

Cible : `src/ui/kit/`. Un fichier par primitive, un test par primitive, aucune `<style>` hors `kit.css`.
18 primitives. Six surfaces seulement gardent leur nom actuel.

| # | Primitive | Aujourd'hui | Action | Test obligatoire |
|---|---|---|---|---|
| 1 | button | `UiButton.vue`, 28 fichiers, 60 usages | réécrire sur jetons | clic, désactivé, focus |
| 2 | icon-button | rien, 241 `<button>` bruts | créer | aria-label obligatoire |
| 3 | input | `UiField.vue` mort, 18 `<input>` bruts | réécrire | saisie, erreur, désactivé |
| 4 | textarea | rien | créer | saisie, autosize |
| 5 | select | `UiSelect.js`, 8 fichiers | garder, réécrire | flèches, Échap, type-ahead |
| 6 | checkbox | rien | créer | Espace, indéterminé |
| 7 | radio | rien | créer | flèches dans le groupe |
| 8 | switch | CSS seul (`apple/switches.css`) | créer | Espace, aria-checked |
| 9 | slider | `UiSlider.js`, 11 fichiers | garder | flèches, Page, Home |
| 10 | segmented | `UiSegmented.vue`, 4 fichiers | garder | flèches, roving tabindex |
| 11 | dialog | `UiDialog.vue` mort, 13 dialogues à la main | réécrire une fois | focus trap, Échap, retour du focus |
| 12 | sheet | rien | créer | glisser, Échap, retour du focus |
| 13 | popover | rien (`tooltip.tsx` Radix seulement) | créer | ancre, Échap, clic dehors |
| 14 | menu | rien | créer | flèches, Home/End, Échap |
| 15 | tooltip | `UiTooltip.vue` mort | réécrire | focus clavier, délai |
| 16 | data-table | rien (`table.tsx` React, 9 fichiers) | créer | tri, sélection, clavier |
| 17 | badge | `UiBadge.vue`, 3 fichiers | garder | ton, icône, texte tronqué |
| 18 | toast | rien (classes `.status*`) | créer | annonce `aria-live` |

Surfaces conservées, six : `UiPanel`, `UiCard`, `UiRow`, `UiEmpty`, `UiRail`, `UiPanelToggle`.
Hors cible : `alert`, `separator`, `scroll-area`, `label`, `progress`, `avatar`. Aucun appelant ne les réclame.
Trois implémentations de bouton aujourd'hui (`UiButton` 60 usages, `<button>` brut 241 côté Vue et 115 côté React) tombent à une seule.

## Les familles de panneaux

61 panneaux recensés, 7 familles. Une entrée de rail par famille vivante (A à F), plus la recherche et le catalogue : 8 entrées au plus pour 14 aujourd'hui.

| Famille | Nombre | Aujourd'hui | Zone cible |
|---|---|---|---|
| A. Rail de couches | 10 | `LayerPanelsView.vue:57-131` | `left`, un ouvert |
| B. Tiroirs de contexte | 4 | `rail-contexte.tsx` | `right` |
| C. Îlots métier | 9 | `src/front/pages/*/monter.tsx` | `right` ou `dock`, en Vue |
| D. Plein écran / ateliers | 7 | cockpit, Revit, steward, factions, admin, provider, accueil | `globe` en plein |
| E. Modales | 3 | `CommandPalette.vue`, `SceneDialog`, `overlay-layer.css` | `overlay` |
| F. Sous-panneaux internes | 5 | cockpit display/radio/slider, bhote-koshi, awareness | enfants de D |
| G. Morts | 33 `.vue` | voir « Ce qui est supprimé » | supprimés |

Contrat de panneau. Huit champs déclarés, ou le panneau n'est pas monté :

1. `id` stable, en kebab-case.
2. `titre` en clé i18n (`vue-i18n` reste).
3. `icône` Material Symbols unique, présente dans le sous-ensemble de `index.html:36`.
4. `ancre` : une des 8 zones.
5. `taille` : `plein`, `tiroir` ou `feuille`. Jamais en pixels.
6. `mode` : `lecture`, `action` ou `atelier`.
7. `repli` initial, persisté.
8. `test` : un `.test.mjs` qui monte le panneau et lit trois éléments.

Neuvième obligation, hors contrat : la feuille mobile qui l'accueille (`search`, `layers`, `context`, `more`). `world-feeds-panel` est ouvert par `mobileShell.js:39` et aucune règle CSS ne l'affiche : ce défaut disparaît avec la zone `sheet`.

## Ce qui est supprimé

| Fichier | Lignes | Raison |
|---|---|---|
| `src/ui/views/panels/AgentOpsPanel.vue` | 2 120 | 0 import, 0 `<kebab-case>` |
| `src/ui/views/panels/AgentPanel.vue` | 286 | idem |
| `src/ui/views/panels/PlatformPanel.vue` | 261 | idem |
| `src/ui/views/panels/RadioPanel.vue` | 158 | idem ; seule UI radio vivante : `CockpitUtilityControls.vue:64-82` |
| `src/ui/views/panels/RadioTuner.vue` | 90 | atteint seulement par `RadioPanel`, mort |
| `src/ui/views/panels/SdrCard.vue` | 72 | idem : le SDR n'a aucun point d'entrée |
| `src/ui/views/panels/AwarenessPanel.vue` | 87 | mort, `AwarenessNames.vue` avec lui |
| `src/ui/views/panels/AwarenessNames.vue` | 8 | atteint seulement par `AwarenessPanel` |
| `src/ui/views/panels/MissionDetail.vue` | 84 | mort : le rejeu n'a pas de sélection de mission |
| `src/ui/views/panels/MissionRoster.vue` | 79 | idem |
| `src/ui/views/panels/BhoteKoshiPanel.vue` | 73 | mort |
| `src/ui/views/panels/PhoneTabBar.vue` | 61 | double `barre-onglets-telephone.tsx`, même `id="mobile-tab-bar"` |
| `src/ui/views/panels/GlobeActions.vue` | 36 | mort, `GlobeCompass.vue` avec lui |
| `src/ui/views/panels/GlobeCompass.vue` | 28 | atteint seulement par `GlobeActions` |
| `src/ui/cctv/CctvPicker.vue` | 33 | mort |
| `src/ui/cctv/CctvCalValue.vue` | 65 | atteint seulement par `CctvPicker` |
| `src/ui/bibliotheque/**/*.vue` (17 fichiers) | 2 246 | refonte entière sans point d'entrée |
| `src/ui/kit/{UiBar,UiBarAction,UiBarInput,UiDialog,UiField,UiToolbar,UiTooltip}.vue` (7) | 359 | 0 appelant chacun |
| `src/ui/bibliotheque/styles/*.css` (9) | 2 119 | jamais chargées : aucun `@import` ne les atteint |
| `src/ui/styles/cyber.css` | 3 049 | second thème complet, chargé toujours, après `apple.css` |
| `src/ui/styles/theme/apple/legacy.css` | 1 906 | 819 `!important` posés pour battre les feuilles héritées |
| `src/ui/styles/app-grid.css` | 844 | remplacé par `30-shell.css` |
| `src/ui/styles/mobile-shell.css` | 685 | seconde autorité ; devient la zone `sheet` |
| `src/ui/styles/theme/apple/exhaustive-a.css` | 478 | thème hérité, remplacé par les jetons |
| `src/ui/styles/theme/apple/exhaustive-b.css` | 219 | idem |
| `src/ui/styles/apple.css` | 62 | index d'imports du thème retiré |
| `src/front/**` (187 fichiers, hors `mechanics/`) | 13 829 | second moteur : plus de tests, plus d'arbre npm |

Totaux : **243 fichiers, 29 337 lignes comptées**, dont 13 829 de `.tsx`. Le décompte se vérifie : 33 `.vue` (5 787 l.) + 7 primitives mortes (359 l.) + 16 feuilles (8 603 + 759 = 9 362 l.) + 187 fichiers React (13 829 l.).
Feuilles de style : 94 → 78 après ces suppressions, 8 en cible. Primitives : 32 → 18. Arbres npm : 2 → 1.
S'y ajoutent ≥ 14 fichiers de test qui protègent des composants invisibles (`radioPanel`, `radioTuner`, `sdrCardActions`, `cctvPicker`, `src/voice/*` ×8, `sceneSurfaces`, `safeFrameView`).

Trois choses ne sont pas supprimées :

1. `src/front/mechanics/**` : 15 tests de fonctions pures, sans JSX. Ils déménagent sous `src/ui/` et restent verts.
2. `vue-i18n` : le contrat de panneau s'appuie dessus ; aucune clé ne se perd.
3. `cesium` et `#cesiumContainer` : le globe est le plan de fond, sa géométrie ne bouge pas.

## Ordre de pose

Dix chantiers, dans l'ordre du document 05. C'est le seul ordre : il n'y en a pas un second.

1. **Geler et mesurer.** On ne change rien : on relève les 9 mesures de départ et quatre captures par largeur. Vert quand `npm test` passe sans échec et que les captures existent.
2. **La grille.** `30-shell.css` remplace `app-grid.css` et `mobile-shell.css`. Vert quand `layoutGrid.test.mjs` passe, que `320/360/64/40` n'existent plus en dur, et qu'une capture ≥1200, 900, 390 montre les 8 zones.
3. **Les jetons.** `10-tokens.css` remplace les deux `tokens.css`. Vert quand `color-no-hex` et `declaration-no-important` passent sur la couche entière, et que les 84 jetons sont lus au moins une fois.
4. **Les 18 primitives.** Une primitive, son test clavier, son remplacement des usages. Vert quand les 241 `<button>` bruts et les 13 dialogues manuels ont un appelant de kit et que les 18 tests clavier passent.
5. **Le contrat de panneau et les familles.** `layouts/panelContract.js` et son test refusent un panneau sans ses 8 champs. Vert quand les 61 panneaux les déclarent, `ancre: null` toléré.
6. **La sortie du thème.** `legacy.css`, `cyber.css` et les trois feuilles `exhaustive-*` tombent, vue par vue, avec une capture de référence par vue. Vert quand plus aucune feuille du thème n'écrit un id.
7. **Le rail et le dock.** `PANEL_RAIL_ITEMS` passe de 14 à 8 entrées au plus. Vert quand une seule entrée est ouverte à la fois et que la recherche vit dans le dock, pas dans le rail.
8. **Le 390 px.** La zone `sheet` porte 4 onglets. Vert quand les 30 fonctions ont un point d'entrée mesuré à 390 px, contre 10 sur 35 aujourd'hui.
9. **La sortie de React.** Les 9 îlots passent en Vue, puis les 4 pages autonomes, puis `src/front/` quitte le dépôt. Vert quand `npm run build` ne produit plus qu'un `dist/`, que `/sources/` ne charge plus `sources.json` en statique, et que le nombre de cas verts n'a pas baissé.
10. **Les fonctions absentes.** Qualification, CKAN, annotation, dessin, multivue, Revit et réglages de provider : un panneau et un test chacun. Vert quand les 7 panneaux sont ouverts par une entrée nommée.

Aucun chantier ne commence avant que le précédent soit sur `main` et mesuré.
