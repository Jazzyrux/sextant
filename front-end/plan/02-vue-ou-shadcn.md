# 02 — Vue ou shadcn : la mesure, puis la décision

Mesures faites sur `main` = `b48422ab`, sur cette machine, avec les commandes de la dernière section.

## Le choix réel

shadcn est déjà dans le dépôt : 12 primitives, `components.json` en style `new-york`, `src/front/components/ui/`.
Vue est déjà la coquille : `index.html` charge `/src/main.js`, et la grille appartient à `src/ui/styles/app-grid.css`.
Les îlots React lisent déjà l'état Vue : 20 fichiers `.tsx` importent `src/ui/stores` ou `src/ui/vueRuntime`, `pont.ts` force `flushSync`.
La question n'est donc pas « Vue ou shadcn » : les deux tournent.
La question est le sens de la frontière, et le nombre de moteurs de rendu à garder.
Trois réponses possibles sont mesurées ci-dessous : A, B, C.

## La table

| Critère | A — statu quo durci (Vue coquille, îlots React) | B — inversion (React coquille, Vue en feuille) | C — un seul moteur : Vue |
|---|---|---|---|
| Poids du paquet servi | 2 piles. Entrée Vue 12 128 692 o / 3 475 971 gzip, plus `Cesium.js` 5 726 887 o / 1 690 694 gzip chargé avant l'application, plus chunk React 275 551 o / 88 230 gzip. Page `/` mesurée : 7 644 122 o transférés, 142 requêtes. | 1 pile, mais Cesium reste : 5 726 887 o / 1 690 694 gzip dans tous les cas. Gain estimé : le chunk partagé React 275 551 o remplace l'entrée Vue 12 128 692 o — non mesuré, le build React n'embarque pas le globe. | 1 pile. Entrée Vue 12 128 692 o / 3 475 971 gzip, `Cesium.js` 5 726 887 o / 1 690 694 gzip, chunk React 275 551 o retiré. CSS servi : 796 606 o / 131 368 gzip. |
| Temps de première peinture | 1 216 ms sur `/`, 2 148 ms de `DOMContentLoaded`, 2 472 ms de `load`, 142 requêtes (`preview_playwright`, cache désactivé). `#loading-screen` est encore dans le DOM après 9 s. | Non mesuré. Référence existante : `/nautique.html`, page React sans globe, 856 ms et 9 requêtes. | 1 216 ms mesurés aujourd'hui, moins le chunk React et les 2 requêtes du pont. Aucun gain à attendre des 1 690 694 o de `Cesium.js`, qui restent. |
| Composants réels à maintenir | 32 primitives pour 18 besoins : 20 côté Vue (`src/ui/kit/`, dont 7 sans appelant) et 12 côté React (`components/ui/`, dont `dialog.tsx` sans importateur). 241 `<button>` bruts côté Vue contre 60 `<UiButton>`. | 32, puis 18 après réécriture des 12 restants en React. 4 pages autonomes déjà en React : rien à refaire de ce côté. | 18. Les 12 primitives React deviennent 18 fichiers Vue dans `src/ui/kit/`, un test par fichier. |
| Couverture des primitives (sur 18) | 6 vivantes en Vue, 6 en React, 6 à écrire des deux côtés pour converger. Aucun des deux kits ne couvre `toast`, `sheet`, `popover`, `menu`, `textarea`. | 12 présentes en React, 6 à écrire (`checkbox`, `select`, `popover`, `switch`, `textarea`, `menu`). `select` et `textarea` existent hors shadcn dans `src/front/molecules/`. | 6 vivantes, 12 à écrire. `reka-ui` n'est dans aucun des deux `package.json` : les 12 s'écrivent à la main ou ajoutent une dépendance. |
| Coût de migration des tests (le brief annonce 14 489 cas ; ce nombre ne se reproduit pas : 11 876 cas dans 1 317 fichiers) | 0 fichier de test perdu. 163 tests `*.test.mjs` de `src/ui/` protègent aujourd'hui les îlots React, parce qu'ils montent l'hôte Vue. | 163 fichiers de test de `src/ui/` à réécrire ou à supprimer, plus `layoutGrid.test.mjs`, plus la liste blanche `UNIT_TEST_ROOTS` de `scripts/run-unit-tests.mjs`. 0 test React existe : aucune couverture n'est transportée. | 0 fichier de test perdu. 15 tests de `src/front/mechanics/**` déménagent sans changement, ils testent des fonctions pures. 1 317 fichiers de test au total restent verts. |
| Écosystème | Deux arbres npm : racine 519 paquets installés, `src/front` 235 paquets verrouillés, 10 dépendances déclarées deux fois. | Un arbre, mais Cesium, Pinia et `vue-i18n` restent à côté de React. 20 fichiers `.tsx` à porter. | Un arbre. Cesium, Pinia et `vue-i18n` restent, `react`, `react-dom`, `radix-ui`, `lucide-react`, `tw-animate-css` sortent du `package.json` racine. |
| Tenir 18 primitives + 15 composants métier | Oui. Le plus gros organisme fait 823 lignes (`console-intel.tsx`), le plus gros `.vue` vivant 1 744 lignes. Rien ne bloque. | Oui. Le plus gros organisme reste `console-intel.tsx` (823 lignes) et les 15 composants métier sont déjà React. | Oui. Dix `.vue` vivants vont de 355 à 1 744 lignes ; aucun organisme React n'a d'équivalent Vue aujourd'hui, les 15 sont à réécrire. |
| Ce qui casse | Rien ne casse : rien ne s'améliore non plus. 32 primitives, 2 arbres npm, 15 fichiers de test sous `src/front` sur 1 317. Le budget de 18 primitives n'est jamais atteint. | 15 500 lignes `.vue` vivantes, 16 magasins Pinia, `app-grid.css`, `mobile-shell.css` et 163 fichiers de test. Le routage par hôte `data-gev-view` disparaît. | 13 829 lignes `.tsx`, les 4 pages autonomes (`/nautique`, `/statut`, `/sources`, `/rendus`), et l'accessibilité Radix des 12 primitives. Le rendu serveur perd ses 9 appels `ssr.tsx`. |

Réserve de lecture : la page React mesurée ne porte pas de globe. Le rapport 1 216 ms contre 856 ms compare une page avec Cesium à une page sans. Le chiffre qui reste comparable est le poids : 7 644 122 o contre 534 998 o.

## D'où vient chaque ligne

| Ligne | Mesure | Fichier de preuve |
|---|---|---|
| Poids du paquet servi | `stat -c%s` + `gzip -9` sur `dist`, puis `transferSize` par requête | §« Les mesures brutes », tableaux 1 et 2 |
| Temps de première peinture | `performance.getEntriesByType('paint')`, cache désactivé, une passe | §« Les mesures brutes », tableau 3 |
| Composants à maintenir | `ls src/ui/kit/*` + `ls src/front/components/ui/*` | 20 + 12 fichiers |
| Couverture des primitives | importateurs comptés fichier par fichier | `grep -rl` par primitive |
| Coût de migration des tests | `find -name '*.test.mjs'` + liste blanche `UNIT_TEST_ROOTS` | 1 317 fichiers, 163 sous `src/ui/` |
| Écosystème | `package-lock.json` racine + `src/front/package-lock.json` | 519 + 235 paquets |
| Tenir 18 + 15 composants | `wc -l` par fichier, plus gros organisme et plus gros `.vue` | 823 l. et 1 744 l. |
| Ce qui casse | lignes `.vue` vivantes, magasins lus par React, tests de `src/ui/` | 15 500 l., 16 magasins, 163 tests |

## La recommandation

**Option C : un seul moteur, Vue. React sort du dépôt, et shadcn ne lègue que l'anatomie de ses 18 primitives, réécrites dans `src/ui/kit/`.**

Les quatre autorités du produit sont déjà en Vue : la page (`index.html`), la grille (`app-grid.css`), l'état (33 magasins Pinia) et les tests (163 fichiers).
Sortir React coûte 13 829 lignes `.tsx` et 0 fichier de test, parce qu'aucun test de composant React n'existe dans le dépôt.
Sortir Vue coûte 15 500 lignes `.vue` vivantes et 163 fichiers de test, et l'option B ne rapporte que 12 primitives qui se recopient en 18 fichiers.

## Ce que la recommandation coûte

18 primitives à écrire ou réécrire, un test clavier par primitive, dans le même commit.
0 fichier de test perdu : 1 317 fichiers et 11 876 cas restent la ligne de base.
1 arbre npm à la place de 2 : `src/front/package.json` et ses 235 paquets verrouillés disparaissent.
4 pages autonomes à porter en dernier : `/nautique` 438 ko, `/statut` 345 ko, `/rendus` 339 ko, `/sources` 6 606 ko.
La page `/sources/` doit d'abord cesser d'importer `src/live/registry.mjs` en statique : 6 278 800 o de JS, 1 738 320 gzip, 95 % du poids de tout le front React.

## Ce qu'elle ne règle pas

2 203 `!important` et 2 285 couleurs en dur dans la couche de style : c'est un problème de feuilles, pas de moteur.
Le 390 px : une seule bascule à 720 px, 10 fonctions atteignables sur 35. Changer de moteur ne change pas ce chiffre.
La duplication de responsabilité : un hôte Vue de 36 à 97 lignes et une île React de 230 à 823 lignes pour une seule fonction. Le portage la supprime, pas la décision seule.

## Les mesures brutes

Build : `npm ci --ignore-scripts` (519 paquets, 25 s), puis `npm run build` (✓ 7,42 s).

| Fichier | Brut (o) | gzip (o) |
|---|---|---|
| `dist/assets/index-*.js` (entrée) | 12 128 692 | 3 475 971 |
| `dist/cesium/Cesium.js` | 5 726 887 | 1 690 694 |
| `dist/assets/index-*.css` | 796 606 | 131 368 |
| `dist/assets/badge-*.js` (React partagé) | 275 551 | 88 230 |
| `dist/assets/badge-*.css` (React partagé) | 55 350 | 9 820 |
| `dist/assets/sources-*.js` (page `/sources/`) | 6 278 800 | 1 738 320 |
| tous les `.js` de `dist/assets` | 23 630 489 | — |
| tous les `.css` de `dist/assets` | 936 195 | — |

322 fichiers dans `dist/assets`. `du -sb dist` = 311 619 996 o.

| Page | FCP | DOMContentLoaded | load | requêtes | transféré | dont JS | dont CSS |
|---|---|---|---|---|---|---|---|
| `/` (Vue) | 1 216 ms | 2 148 ms | 2 472 ms | 142 | 7 644 122 o | 7 046 518 o | 139 275 o |
| `/nautique.html` (React) | 856 ms | 808 ms | 808 ms | 9 | 534 998 o | 31 755 o | 10 119 o |

Une passe, cache désactivé, sans limitation CPU : les valeurs absolues varient, le rapport 7,64 Mo contre 0,53 Mo tient.

## Les mesures à refaire

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
stat -c%s dist/assets/index-*.js dist/cesium/Cesium.js dist/assets/index-*.css
gzip -9 -c dist/assets/index-*.js | wc -c
# première peinture, sur le build servi par `npx vite preview` :
#   performance.getEntriesByType('paint') + performance.getEntriesByType('resource')
```

Trois chiffres auditent la décision : l'entrée Vue en gzip, le nombre de fichiers de test sous `src/ui/`, et le nombre de primitives réellement importées.
Si l'entrée Vue descend sous 1 000 000 o gzip et que `reka-ui` entre dans le `package.json`, l'option C devient meilleure ; elle ne devient pas pire.
