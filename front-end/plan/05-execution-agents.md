# 05 — Exécution par les agents

Base : `main` = `b48422ab`. Ce document applique l'ordre de pose du document 03.

## La règle

Aucun chantier ne commence avant que le précédent soit sur `main` et mesuré.
Un chantier = une branche = une série de commits. Le nom de branche est `refonte/NN-titre`.
Une porte qui échoue annule le chantier. On revient à `main`, on ne rafistole pas.
La mesure de départ est le chantier 1. Sans elle, aucun chiffre d'après n'est comparable.
Le message de commit suit la convention du dépôt (`feat(atlas): …`, `fix(atlas): …`) : une phrase au présent qui dit pourquoi.
La porte passe trois fois : sur la branche, dans `.github/workflows/ci.yml` (`npm test`, `npm run lint:all`, `npm run build`), et dans `qa-front.yml` pour les mesures d'écran.

## Les dix chantiers

### Chantier 1 — Geler et mesurer

**Périmètre** : `package.json`, `scripts/run-unit-tests.mjs`, `scripts/qa-layout-geometry.mjs`, `scripts/qa-captures-diff.mjs` (nouveau), `docs/captures/layout/` (existe déjà, il reçoit les captures), `front-end/plan/mesures/` (nouveau). 0 fichier de `src/ui/` ni `src/front/` touché.
**Porte mesurable** : `npm test` vert, 0 échec, 11 876 cas comptés (`grep -rhoE '^\s*(it|test)\(' src --include='*.test.mjs' | wc -l`), 1 317 fichiers. Puis `node scripts/qa-layout-geometry.mjs` sur 390, 430, 768 et 1440 px, 0 chevauchement, 0 surface hors viewport. Quatre captures par largeur écrites dans `docs/captures/layout/`.
**Mesure à l'écran** : quatre captures de référence par largeur, à 1440, 768, 430 et 390 px, archivées et comparables.
**Rôle des sous-agents** : Sonde relève les compteurs, sans interpréter. Vérificateur refuse tout chiffre sans commande. Personne ne touche `src/ui/` ni `src/front/`.
**Rollback** : aucun besoin, le chantier n'ajoute que des captures et un relevé.

### Chantier 2 — La grille unique

**Périmètre** : `src/ui/styles/layers/30-shell.css` (nouveau, 160 lignes au plus), `src/ui/styles/app-grid.css` (844 l., supprimé), `src/ui/styles/mobile-shell.css` (685 l., supprimé), `src/ui/mobileShell.js:22` (720 → 767), `src/ui/styles/layoutGrid.test.mjs`, `style.css`. 6 fichiers.
**Porte mesurable** : `node --test src/ui/styles/layoutGrid.test.mjs` vert sur le nouveau fichier. `grep -c '!important' src/ui/styles/layers/30-shell.css` = 0. `grep -cE '320px|360px|64px|40px' src/ui/styles/layers/30-shell.css` = 0 hors jetons. `node scripts/qa-layout-geometry.mjs` sur 390, 430, 768, 1440 : 0 chevauchement.
**Mesure à l'écran** : les 8 zones du document 03 occupent la même place aux quatre largeurs, et la feuille mobile s'ouvre sans déplacer le globe à 390 px.
**Rôle des sous-agents** : Architecte écrit les 4 blocs de grille et les areas. Builder-grille applique les 6 fichiers. Sonde remesure les rectangles. Vérificateur refuse si une zone n'est pas rectangulaire.
**Rollback** : `git revert` du commit de grille ; `app-grid.css` revient intact.

### Chantier 3 — Les jetons

**Périmètre** : `src/ui/styles/layers/10-tokens.css` (nouveau, 84 jetons), `src/ui/styles/tokens.css` (125 l.), `src/ui/styles/theme/apple/tokens.css` (168 l.), `.stylelintrc.json`, `package.json` (`lint:css`). 5 fichiers.
**Porte mesurable** : `npm run lint:css:all` vert avec `color-no-hex`, `declaration-no-important` et `selector-max-id: 0` sur toute la couche. `grep -oE '\-\-[a-z-]+' src/ui/styles/layers/10-tokens.css | sort -u | wc -l` = 84. `grep -rE '#[0-9a-fA-F]{3,8}' src/ui/styles/layers/ | wc -l` = 0.
**Mesure à l'écran** : aucune couleur ne change à l'écran. Une capture par vue est identique à la référence du chantier 1, à 3 % près par pixel.
**Rôle des sous-agents** : Architecte fixe les 11 familles et les noms. Builder-jetons choisit les noms hérités à aliasser. Sonde compte les jetons lus. Vérificateur refuse un jeton déclaré et jamais lu.
**Rollback** : les deux `tokens.css` d'origine restent dans l'historique. Un revert rend l'état du chantier 2.

### Chantier 4 — Les 18 primitives

**Périmètre** : `src/ui/kit/` (20 primitives, 18 fichiers `.vue` et `UiSelect.js` + `UiSlider.js` + `kit.css`), `src/ui/kit/index.js`, 7 primitives mortes supprimées (`UiBar`, `UiBarAction`, `UiBarInput`, `UiDialog`, `UiField`, `UiToolbar`, `UiTooltip`, 359 l.), les 126 `.vue` qui portent 241 `<button>` bruts et 13 dialogues manuels. ≈ 96 fichiers.
**Porte mesurable** : 18 tests clavier verts (Tab, Échap, flèches, retour du focus). `grep -rE '<button[ >]' src/ui --include='*.vue' | wc -l` = 0. `grep -rc 'role="dialog"' src/ui --include='*.vue' | grep -v ':0' | wc -l` = 0. `npm run lint:css` vert sur `kit.css`.
**Mesure à l'écran** : chaque bouton, champ, sélecteur et dialogue se comporte pareil au clavier et à la souris, à 1440 et à 390 px. Un dialogue garde le focus et le rend.
**Rôle des sous-agents** : Architecte écrit le contrat de chaque primitive (états, tailles, tons). Builder-primitives les écrit une par une, avec son test. Vérificateur refuse une primitive sans test clavier. Personne d'autre ne peut modifier `src/ui/kit/`.
**Rollback** : les primitives vivantes gardent leur nom et leur API ; un revert par primitive est possible, le kit ne casse pas d'un bloc.

### Chantier 5 — Le contrat de panneau et les familles

**Périmètre** : `src/ui/layouts/panelContract.js` (nouveau), `src/ui/layouts/panelContract.test.mjs` (nouveau), `src/ui/panelRailCatalog.js`, `src/ui/views/LayerPanelsView.vue:57-131`, les 61 panneaux, 33 `.vue` morts supprimés (5 787 l.), `src/ui/bibliotheque/styles/*.css` (9 fichiers, 2 119 l.). ≈ 110 fichiers.
**Porte mesurable** : `node --test src/ui/layouts/panelContract.test.mjs` vert : 61 panneaux déclarent leurs 8 champs. `grep -rL 'ancre' src/ui/views/panels/*.vue | wc -l` = 0. `find src/ui -name '*.vue' | wc -l` = 93. `npm test` vert, 0 échec.
**Mesure à l'écran** : chaque panneau s'ouvre depuis une entrée de rail nommée, se replie et se souvient de son repli au rechargement. Aucun panneau ne s'ouvre sans titre.
**Rôle des sous-agents** : Architecte arbitre la liste des 61 et leur famille. Builder-panneaux applique le contrat, famille par famille. Sonde vérifie chaque point d'entrée à l'écran. Vérificateur refuse un panneau sans ancre ou sans test.
**Rollback** : le contrat est additif jusqu'au dernier commit. La suppression des 33 `.vue` est un commit séparé, réversible seul.

### Chantier 6 — La mort du thème apple

**Périmètre** : `src/ui/styles/theme/apple/legacy.css` (1 906 l.), `src/ui/styles/cyber.css` (3 049 l.), `src/ui/styles/theme/apple/exhaustive-a.css` (478 l.), `src/ui/styles/theme/apple/exhaustive-b.css` (219 l.), `src/ui/styles/apple.css` (62 l., l'index d'imports), `style.css`. 6 fichiers, 5 714 lignes, dont 759 hors du décompte du document 03.
**Porte mesurable** : `grep -c '!important' -r src/ui/styles/ | wc -l` = 0 pour les 6 fichiers touchés. `npm run lint:css:all` vert avec `selector-max-id: 0` sur la couche. `node scripts/qa-front-geometry.mjs` vert. `node scripts/qa-captures-diff.mjs --ref docs/captures/layout --tolerance 0.03` : 13 vues, 0 écart au-dessus de 3 % par pixel.
**Mesure à l'écran** : les 13 vues gardent leur apparence de référence, sauf les 4 corrections documentées, à 1440 et à 390 px.
**Rôle des sous-agents** : Architecte décide l'ordre de retrait, fichier par fichier, et gèle les captures. Builder-thème retire une feuille, une vue à la fois. Vérificateur compare chaque capture à la référence et peut refuser une vue.
**Rollback** : une feuille à la fois, un commit à la fois. `legacy.css` est le dernier commit du chantier, jamais le premier.

### Chantier 7 — Le rail et le dock

**Périmètre** : `src/ui/panelRailCatalog.js`, `src/ui/views/PanelRailView.vue`, `src/ui/views/LayerPanelsView.vue`, `src/ui/views/panels/SourcesLinkPanel.vue`, `src/ui/styles/command-dock.css` (local, non supprimé), `src/ui/views/CommandDockView.vue`, `src/ui/leftPanelRail.js`, `src/ui/rightPanelRail.js`. 8 fichiers.
**Porte mesurable** : `node -e "import('./src/ui/panelRailCatalog.js').then(m=>console.log(Object.keys(m.PANEL_RAIL_ITEMS).length))"` = 8 au plus, contre **14** aujourd'hui (`data-panel`, `agent-ops-panel`, `factions-panel`, `offer-panel`, `utilities-panel`, `scene-panel`, `pp-toggles`, `cctv-panel`, `weather-panel`, `news-panel`, `recent-imagery-panel`, `street-level-panel`, `world-feeds-panel`, `global-context-panel`). `grep -c 'live-sources-panel' src/ui/panelRailCatalog.js` = 1 (il n'en a aucune aujourd'hui). `npm test` vert.
**Mesure à l'écran** : le rail gauche montre 8 icônes au plus, une seule à la fois est ouverte, et la recherche se trouve dans le dock, pas dans le rail.
**Rôle des sous-agents** : Architecte fixe la table famille → icône → zone. Builder-rail applique. Sonde compte les entrées ouvertes à l'écran. Vérificateur refuse une entrée sans zone.
**Rollback** : le catalogue est une table gelée. Un revert rend les 14 entrées d'un coup.

### Chantier 8 — Le 390 px

**Périmètre** : `src/ui/mobileShell.js`, `src/ui/styles/layers/30-shell.css` (zone `sheet`), `src/ui/views/panels/*` (les 14 panneaux mobiles actuels), `scripts/qa-mobile-reach.mjs` (nouveau), `scripts/qa-layout-geometry.mjs`. 1 script, 1 constante, 14 panneaux.
**Porte mesurable** : `node scripts/qa-mobile-reach.mjs --width 390` : 30 fonctions sur 30 du périmètre mobile ont un point d'entrée mesuré, contre 10 sur 35 aujourd'hui. Les 5 restantes attendent la décision 1 du document 00, qui choisit entre feuille à 4 onglets et cockpit complet. `node scripts/qa-layout-geometry.mjs` à 390 et 430 px : 0 chevauchement, 0 surface hors viewport. `grep -c 'world-feeds-panel' src/ui/styles/layers/30-shell.css` = 1 (aujourd'hui 0, panneau invisible).
**Mesure à l'écran** : à 390 px, les 4 onglets de la feuille ouvrent les 30 fonctions, sans panneau qui déborde et sans barre qui se chevauche.
**Rôle des sous-agents** : Architecte définit ce qu'est « atteignable » (point d'entrée mesurable, pas une capture). Builder-mobile pose les feuilles. Sonde mesure chaque fonction. Vérificateur refuse une fonction atteinte seulement par un commentaire.
**Rollback** : `mobileShell.js` garde son ancienne constante dans l'historique ; un revert remet la bascule à 720 px.

### Chantier 9 — React sort

**Périmètre** : `src/front/**` (187 fichiers, 13 829 lignes), `src/front/node_modules/` (117 Mo sur disque, non versionnés : `git ls-files src/front/node_modules | wc -l` = 0), `src/main.js:4`, `package.json` (react, react-dom, radix-ui, lucide-react, class-variance-authority, tailwind-merge, `@vitejs/plugin-react`, tw-animate-css), `vite.nautique.config.js`, les 9 `monter.tsx` et 9 `ssr.tsx`, les 4 pages autonomes. ≈ 200 fichiers.
**Porte mesurable** : `npm run build` produit un seul `dist/` et zéro chunk `badge-*.js`. `grep -c '"react"' package.json` = 0. `npm test` vert, 0 échec, nombre de cas ≥ 11 876. `du -sb dist` ≤ 311 619 996 octets (mesure du chantier 1). `ls src/front/mechanics` = 15 tests déménagés sous `src/ui/`, verts.
**Mesure à l'écran** : les 9 îlots et les 4 pages s'affichent à l'identique, à 1440 et à 390 px. `/sources/` charge en moins de 2 s au lieu de 6,28 Mo de JS.
**Rôle des sous-agents** : Architecte décide l'ordre (îlots d'abord, pages autonomes en dernier). Builder-react porte un îlot à la fois, avec la vue Vue hôte. Vérificateur refuse si un cas vert disparaît. Sonde compare les captures avant et après.
**Rollback** : le chantier avance îlot par îlot. `src/front/` ne quitte le dépôt qu'au dernier commit, quand les 13 surfaces sont portées.

### Chantier 10 — Les fonctions absentes

**Périmètre** : nouvelles surfaces pour la qualification, le catalogue CKAN, l'annotation, le dessin, la multivue d'imagerie, le 3D Revit et les réglages de provider. ≈ 14 fichiers : 7 panneaux et 7 tests, dans `src/ui/views/panels/` et `src/ui/kit/`.
**Porte mesurable** : 7 tests de panneau verts. 7 entrées dans `panelRailCatalog.js` ou dans une zone déclarée. `ls src/ui/views/panels/QualificationPanel.vue` existe et son test passe : aucune qualification n'existe aujourd'hui. Aucun cas vert perdu.
**Mesure à l'écran** : chaque fonction a un bouton nommé, s'ouvre dans sa zone, et fait ce que son test décrit, à 1440 et à 390 px.
**Rôle des sous-agents** : Architecte rédige le contrat de chaque fonction avant le code. Builder-fonctions écrit un panneau et son test. Vérificateur refuse une fonction sans entrée de rail et sans mesure à l'écran.
**Rollback** : ce chantier n'ajoute que du neuf. Une fonction refusée se supprime sans effet de bord.

## Ce qui n'est pas un chantier

Refaire un panneau parce qu'il est laid : la beauté n'est pas une porte, elle vient après le contrat.
Ajouter un thème : il y en a deux, un de trop. Le chantier 6 les fait tomber.
Ajouter une dépendance : `reka-ui` n'est pas installé, et ne le sera pas sans décision (document 06).
« Améliorer » un test : un test qui protège un composant invisible est supprimé avec son composant, jamais réécrit pour passer.

## Le tableau de bord

Les mesures de départ. Chaque porte d'après se compare à cette colonne, jamais à une impression.

| Mesure | Valeur sur `main` = `b48422ab` |
|---|---|
| Cas de test | 11 876 dans 1 317 fichiers |
| CSS servi | 1 148 083 o, 235 668 o gzip |
| `!important` | 2 203 |
| Couleurs en dur | 2 285 |
| Entrées de rail | 14 |
| Fonctions à 390 px | 10 sur 35 |
| Entrée JS du globe | 12 128 692 o, 3 475 971 o gzip |
| Première peinture | 1 216 ms, 7 644 122 o transférés |
| Poids de `dist/` | 311 619 996 o |

Les commandes qui donnent ces valeurs, rejouées sur `main` :

```sh
grep -rhoE '^\s*(it|test)\(' src --include='*.test.mjs' | wc -l                              # 11 876
(find src -name '*.css' -not -path '*/node_modules/*' -exec cat {} + ; cat style.css) | wc -c  # 1 148 083
grep -ro '!important' src/ui/styles | wc -l                                                     # 2 203
stat -c%s dist/assets/index-*.js                                                                # 12 128 692
du -sb dist                                                                                     # 311 619 996
```

Deux écarts de méthode, assumés : sur une portée plus large (toutes les feuilles de `src`, hors `node_modules`), les couleurs en dur montent à 2 312 et les `!important` à 2 211. Les chiffres de ce tableau sont ceux des commandes ci-dessus, et c'est 2 285 qui fait foi : 741 valeurs hex et 1 544 `rgb`/`rgba` dans `src/ui/styles`.
Les 11 876 cas sont un comptage de déclarations, pas une exécution. La porte du chantier 1 est le nombre de cas **verts** après `npm test`, et c'est lui qui fait foi.

| Chantier | Fichiers touchés | Lignes supprimées | Lignes ajoutées | Porte | État |
|---|---|---|---|---|---|
| 1 Geler et mesurer | 6 | 0 | 0 | `npm test` 0 échec, 11 876 cas | à faire |
| 2 Grille unique | 6 | 1 529 | 160 | `layoutGrid.test.mjs` + 4 largeurs | à faire |
| 3 Jetons | 5 | 293 | 120 | `lint:css:all` vert, 84 jetons | à faire |
| 4 18 primitives | 96 | 359 | 1 200 | 18 tests clavier, `<button>` = 0 | à faire |
| 5 Contrat et familles | 110 | 7 906 | 200 | 61 panneaux, 8 champs | à faire |
| 6 Mort du thème | 6 | 5 714 | 0 | `!important` = 0, 13 captures | à faire |
| 7 Rail et dock | 8 | — | — | 8 entrées, recherche au dock | à faire |
| 8 390 px | 15 | 0 | 150 | 30 fonctions sur 30 | à faire |
| 9 React sort | 200 | 13 829 | — | 1 `dist/`, 0 cas perdu | à faire |
| 10 Fonctions absentes | 14 | 0 | — | 7 panneaux, 7 tests | à faire |
| **Total supprimé** | **243** | **29 337** | — | | |

La colonne « fichiers touchés » compte par chantier : un même fichier peut être touché par trois chantiers, elle ne s'additionne donc pas.
Les 243 fichiers et les 29 337 lignes sont les fichiers supprimés une seule fois : la table du document 03, qui compte déjà les trois feuilles de thème du chantier 6 (`exhaustive-a.css` 478 l., `exhaustive-b.css` 219 l., `apple.css` 62 l.).
La colonne « lignes supprimées » ne s'additionne pas : les 293 lignes du chantier 3 sont remplacées, pas supprimées, et le total 29 337 ne compte que les suppressions réelles.
Lignes ajoutées marquées `—` : le nombre dépend de la taille des 9 îlots portés en Vue, qui n'est pas connue avant le chantier 9.
