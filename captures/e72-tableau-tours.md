# Étape 72 — tableau des tours (prod, 24/12/2026)

Site : `https://sextant-application-wgbp6l.freebuff.site` — build `?v=20261224d`, production `atlas-etape72-prod-20261224f` (`published: true`). Navigateur mobile 390×844, sessions neuves.

| Tour | Réponse (ce que l'écran montre) | Temps | Ce qui a changé dans le dossier | Ce qui reste cassé / limité (montré tel quel) |
|---|---|---|---|---|
| **Implantation — tour 1** « Je veux ouvrir une boulangerie à Châteaudun, Mainvilliers et Saint-Lubin-des-Joncherets (28). Compare ces communes. » | Dossier « Implantation commerciale — Châteaudun » : **10 indicateurs**, **14 étapes** de film, 3 scénarios [H] chiffrés, vue simulation terrain, **passé** DVF 2024→2025 + population INSEE 2017–2024 (8 millésimes) + niveau de vie FiLoSoFi 2017–2021 (5 millésimes), **futur** 12 projets/annonces datés avec URL et requête, **actualité** Google News RSS 8 articles datés (2026-12-23, 2026-12-22, 2026-12-20) lus le 2026-12-24, **2 recherches par métier** (Concurrence, Passé et futur) avec requête/URL/date, **BODACC** 6 annonces datées (2026-12-16, 2026-12-04) à Châteaudun. | **17,1 s** | Naissance du dossier : **16 sous-requêtes** (moteur 5 + équipe 11), aucune erreur « Too many subrequests », modèle 2 appels courts réussis. | RPPS non chargé pour ce dossier non-santé (lecture réservée au dossier santé, budget borné) : généralistes non mesurés ici ; densité RPPS de Châteaudun **non mesurée**. Google News RSS et Bing ont répondu ; GDELT non sollicité (arrêt à la première source qui rend). |
| **Implantation — tour 2** « Et quels projets, chantiers, ouvertures ou fermetures récentes à Châteaudun ? » | Même dossier passé à **TOUR 2** : **10 indicateurs**, film 14 étapes, **actualité relue** le 2026-12-24 via Google News RSS (8 articles datés 2026-12-23/22/20, mêmes faits datés + URL), **recherches par métier relancées** (Concurrence, Passé et futur ; 8 articles chacune), **BODACC relu** : 6 annonces datées 2026-12-16/04, dont « Cafe Relax » et « Radiations SAKHI ZAI ». | **9,4 s** | `tours` 1 → 2 ; **5 sous-requêtes** (moteur 0 + équipe 5), aucune relance du moteur ; actualité et recherches reparties sans réseau moteur ; aucun « Too many ». | Aucune tendance nouvelle créée au tour 2 (les tendances 2017–2024 et 2017–2021 restent celles du tour 1) ; pas de permis de construire nominatif dans les articles rendus (seuls BODACC et presse datée sont affichés, rien d'inventé). |
| **Santé — tour 1** « Je cherche une maison de santé autour de Sedan (08). Où l'offre de soins est-elle la plus sous tension ? » | Dossier « Santé et offre de soins — Sedan » : **6 indicateurs**, **14 étapes** de film, **RPPS lu** : Sedan **19 généralistes, 114,0 /100 000 hab.** (millésime 2026-12-23), communes voisines 0 à 1, **3 scénarios [H]** (ouverture de 2 généralistes : densité après ouverture 126 /100 000 ; départ de 10 % : 17,1 médecins restants ; vieillissement +2 pts : 3 937 seniors 65+), séries population 2017–2024 et revenu 2017–2021, actualité Google News RSS 8 articles datés, **2 recherches par métier** (Santé, Passé et futur), BODACC 6 annonces datées. | **30,0 s** | **17 sous-requêtes** (moteur 9 + équipe 8), aucune erreur de sous-requêtes, RPPS présent, généralistes et densité calculés. | Seuil de sous-dotation ARS non fourni par la source : aucune commune n'est déclarée « sous-dotée » et aucun zonage n'est inventé. Un médecin peut être rattaché à plusieurs communes (comptage RPPS par commune de structure). |
| **Santé — tour 2** « Et quels projets, chantiers ou ouvertures récentes à Sedan ? » | Même dossier à **TOUR 2** : **6 indicateurs**, actualité relue le 2026-12-24 via **Bing News RSS** (8 articles datés 2026-12-21, dont lardennais.fr et lunion.fr), **BODACC relu** : 6 annonces datées **2026-12-24 et 2026-12-23** (créations BUREL, ZELLATI ; radiation Hertzog ; vente DIDOT/CHABOTIER), recherches par métier relancées (Passé et futur : 8 articles Google News RSS). | **12,9 s** | `tours` 1 → 2 ; **9 sous-requêtes** (moteur 1 + équipe 8) ; Google News RSS du tour 2 a échoué **HTTP 429** → repli Bing réussi et échec écrit ; la recherche « santé » du tour 2 a échoué avec les codes **HTTP_429**, **VIDE**, **VIDE** et **SOURCES_ECHEC** affichés tels quels. | Recherche par métier « santé » sans article au tour 2 (sources en échec écrites, aucun article inventé) ; GDELT non sollicité. |

## Tendances calculées (séries réelles INSEE, hors extrapolation)

- **Châteaudun** : population municipale 13 195 (2017) → 12 800 (2024), **−0,43 %/an** sur 8 millésimes ; niveau de vie médian FiLoSoFi 18 040 € (2017) → 19 300 € (2021), **+1,70 %/an** sur 5 millésimes ; DVF médian 1 243 €/m² (2024) → 1 237 €/m² (2025), **−0,5 %**.
- **Mainvilliers** : population 11 182 (2017) → 10 514 (2024), **−0,88 %/an** ; niveau de vie 18 870 € (2017) → 20 670 € (2021), **+2,30 %/an** ; DVF 2 205 → 2 278 €/m², **+3,3 %**.
- **Saint-Lubin-des-Joncherets** : population 3 995 (2017) → 4 095 (2024), **+0,35 %/an** ; niveau de vie 19 840 € (2017) → 21 300 € (2021), **+1,79 %/an** ; DVF 1 479 → 1 653 €/m², **+11,8 %**.
- **Sedan** : population 16 428 (2017) → 16 638 (2024), **+0,18 %/an** ; niveau de vie 16 050 € (2017) → 17 180 € (2021), **+1,72 %/an**.
- Les prolongements sont marqués **[H]** (hypothèse de taux constant, pas une prévision). FiLoSoFi 2017–2021 seulement : le millésime 2023 (Filosofi 2) n'est pas mélangé (méthodologie différente).

## Sources vivantes lues depuis la prod

- **Google News RSS** : source principale, rendue en prod (implantation tours 1 et 2, santé tour 1, recherche Passé et futur santé tour 2), articles datés et URL, lus le 2026-12-24 ; dates d'articles du 2026-12-20 au 2026-12-23.
- **Bing News RSS** : repli fiable en prod quand Google échoue (santé tour 2 : 8 articles datés 2026-12-21, lus le 2026-12-24).
- **BODACC (DILA/OpenDataSoft)** : annonces officielles datées par commune, lues à chaque tour (Châteaudun 2026-12-16/04 ; Sedan 2026-12-24/23).
- **Flux direct ICI** par département : branché en 3e secours (testé en unité ; non nécessaire en prod ce jour car Google/Bing ont répondu).
- **GDELT** : 4e secours, non sollicité quand une source précédente rend des articles.
- Chaque source tentée en échec porte son code : `HTTP_429`, `TIMEOUT`, `VIDE`, `HTTP_503`, `SOURCES_ECHEC`.

## Mobile 390×844 — film, indicateur, chat

- Film du débat au premier plan mobile : zoom caméra **13,35** (`baseZoom 12,5 + 0,85`, plafond 14,5), état `film.on = true`, étape 1/14, barre de sortie visible (`e72-mobile-film-390.png`).
- Sortie du film : `film.on = false`, lecture effacée, overlay restauré ; capture de code/test `atlas-film-reading` et `data-adp-*` intacte.
- Bascule d'indicateur vérifiée : `ind-population` → `ind-age65`, overlay passé de « Sedan:16 667 hab. » à « Sedan:23,6 % » / « Wadelincourt:24,4 % » (8 points).
- Chat toujours présent (`#atlas-ai`) et lecture du film branchée (`#atlasFilmReading` dans `#aiw-messages`, test étape 71 vert).

## Ce qui reste bloqué et pourquoi

- **Limite Worker** : la limite réelle de 50 sous-requêtes est atteinte en prod autour de 20 appels comptés (le reste vient des lectures de session/modèle de l'invocation). Le dossier est donc borné à **18 sous-requêtes comptées moteur + équipe** (moteur ≤14, équipe = 18 − moteur, plancher 4). Au-delà, les sources non lues sont écrites avec `[BUDGET]` ; la matrice OSRM ne retombe plus jamais sur les paires et rend `WORKER_BUDGET_MATRIX` avec `pairsNeeded` et `maxRouteCalls` (ex. 3 communes = 6 appels si table indisponible).
- **Agrégats statiques INSEE** : 96 fichiers départementaux générés (5,8 Mo), population 2017–2024 et niveau de vie 2017–2021 ; aucune tendance sur un seul millésime.
- **RPPS hors santé** : non chargé pour ne pas dépasser le budget ; écrit tel quel. Dans le dossier santé, RPPS est lu et les 3 scénarios sont calculés.
- **Seuil ARS de sous-dotation** : non fourni par RPPS, donc statut « sous-doté » non déclaré.
- **Permis de construire nominatifs** : aucune source ouverte datée par commune branchée au-delà du BODACC et de la presse ; rien n'est inventé.
- **GDELT** : non interrogé si Google/Bing/ICI a rendu des articles (choix de budget).

## Preuves navigateur (fichiers)

- `e72-implantation-tour1-390.png`, `e72-implantation-tour2-390.png` : réponses des tours 1 et 2 (budget 16 puis 5, aucun « Too many »).
- `e72-implantation-tour1-dossier-390.png`, `e72-implantation-tour1-actualite-390.png` : tiroir Dossier mobile (indicateurs, puis futur/actualités).
- `e72-sante-tour1-390.png`, `e72-sante-tour2-390.png` : dossier santé (RPPS Sedan 19 médecins/114 pour 100 000, 3 scénarios ; tour 2 Bing + BODACC + codes d'échec).
- `e72-mobile-film-390.png` : film mobile au premier plan (zoom 13,35).
