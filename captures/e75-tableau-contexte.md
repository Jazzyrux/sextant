# Étape 75 — contexte décisif à chaque demande (prod 2026-12-24)

Site : `https://sextant-application-wgbp6l.freebuff.site` (siteId `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`, prod `atlas-etape75-prod-20261224f`, `published: true`).
Version assets : `20261224i`. Passe 3 séparée : `POST /api/ai/contexte-decisif` (plafond 8 sous-requêtes, comptés par source et par agent).

## 1. Deux dossiers réels en prod (390×844)

### A. Santé — Sedan (08), « Je cherche une maison de santé autour de Sedan (08). »

- Tour complet : **6,63 s** — moteur 2,22 s + équipe 2,62 s + contexte 1,00 s. Passe contexte : **6 / 8 sous-requêtes**, 758 ms.
- **Urbanisme — trouvé** : presse datée (msn.com 2026-11-27 « Accès aux soins : la stratégie d'Ardenne Métropole… » ; batiactu.com 2026-08-28 « Construction de logements : les permis reculent… » ; lemoniteur.fr 2026-07-28 et 2026-06-24). Manque : Sitadel2 / ANRU non branchés dans le Worker.
- **Chantiers — trouvé** : batiactu.com 2026-08-28 (permis/mises en chantier). Durée et emprise non publiées : non extrapolées.
- **Météo — trouvé** : Open-Meteo Forecast 2026-12-24, 7,6 °C / 0 mm ; max/min prévus 11,4 / -0,3 °C ; pluie cumulée 4,8 mm sur 5 j. Normales 1991-2020 maille dép. 08 (chef-lieu Charleville-Mézières, modèle MRI_AGCM3_2_S) : décembre 3,6 °C, annuelle 10,4 °C. Manque : vigilance Météo-France.
- **Politique — non trouvé** : aucun scrutin/majorité/délibération daté dans la presse lue ; source cherchée : RNE / data.gouv, délibérations, presse. RNE non branché.
- **Saisonnalité — partiel** : courbe mensuelle réelle des normales (jan 2,7 … juil 18,4 … déc 3,6 °C), maille département ; aucune série mensuelle de ventes/fréquentation trouvée → aucune saisonnalité commerciale inventée.
- **Quartiers inégaux — trouvé** : INSEE RP 2022 + FiLoSoFi 2021 IRIS. Plus riche : **Fond de Givonne, 22 560 €/an médian**, pauvreté 15 %, 1 576 hab., à 2,9 km. Plus pauvre : **ZUP 1, 14 060 €/an**, pauvreté 49 %, à 1,6 km. Commune : 17 549 €/an (11 IRIS), pauvreté 32,3 %. Écart **1,6 ×**.
- **Cours d'eau — trouvé** : Vigicrues tronçon LO17 · vert à 0,6 km ; **Hub'Eau hydrométrie API v2, La Meuse à Sedan (B502001001), 288,8 cm (2 888 mm) au 2026-12-24T07:30Z**, min/max lus sur 200 obs. : 286–289 cm, station à 0,7 km (`code_entite=B502001001&grandeur_hydro=H`). Manque : seuils de crue, Explore2/Drias.
- **50 000 scénarios locaux — graine 721178986**, temps Worker `< 1 ms` (horloge arrondie à la ms ; 52 ms mesurés en local Node), aucune LLM par scénario.
  - Base sans contexte : 1 667 patients potentiels/an (population × 10 % [H]).
  - **Médiane 1 611 ; P10 1 297 ; P90 1 948 ; pire 1 028 ; meilleur 2 323 ; probabilité sous seuil 57,6 %**.
  - Histogramme 20 classes : p. ex. 1 287–1 352 : 3 551 ; 1 481–1 546 : 4 264 ; 1 611–1 676 : 4 390 ; 1 935–1 999 : 2 271 ; 2 259–2 323 : 41.
  - **Sensibilité** : Revenu du quartier / commune **41,6 %** (plage 0,80 → 1,29 ×) ; Chantier/gare en travaux 15,6 % (0,85 → 1 ×) ; Croissance population 14,1 % (-1,43 → +1,76 %/an, INSEE PMUN 2017–2024) ; météo 0,9 % ; hauteur d'eau 0 % (plage 2 864 → 2 893 mm).
  - **Avant / après contexte** : 1 667 → **1 487 (-10,8 %)**. Paramètres sans donnée : DVF (moins de 2 années publiées) = « inconnu », exclu du tirage.
- **Questions non scriptées** : chaque spécialiste cite le lieu, la date, le métier et les faits déjà lus (ex. « le lieu donne déjà : prévision lue 7,6 °C / 2 mm au 2026-12-24 ; tronçon LO17 à 0,6 km ; station La Meuse à Sedan à 0,7 km »).
- Capture 390×844 (carte + « Contexte décisif » 6 dimensions) : `captures/e75-sedan-contexte-390.png` ; indicateur IRIS posé sur le globe (ZUP 1 min 14 060 €, Fond de Givonne max 22 560 €).

### B. Santé — Lyon (69), « Je cherche une maison de santé à Lyon (69). »

- Tour complet : **7,05 s** — moteur 3,36 s + équipe 1,15 s + contexte 1,46 s. Passe contexte : **6 / 8 sous-requêtes**.
- **Quartiers inégaux — trouvé** : 185 IRIS. Plus riche : **Les Belges (Lyon 6e), 41 640 €/an**, pauvreté 5 %, 2 107 hab. Plus pauvre : **Viviani (Lyon 8e), 14 040 €/an**, pauvreté 49 %, à 4,3 km. Commune : 25 884 €/an, pauvreté 15,8 %. **Écart 2,97 ×**. (Arrondissements retrouvés par nom « Lyon … Arrondissement ».)
- **Cours d'eau — trouvé** : **La Saône à Couzon-au-Mont-d'Or (U471001003), 319,1 cm (3 191 mm) au 2026-12-24T08:00Z**, min/max 200 obs. : 312–343 cm, station à 9,6 km ; Vigicrues RS14 · vert à 0,3 km.
- **Météo — trouvé** : Open-Meteo 4,9 °C / 0 mm, max/min 10,6 / 2,4 °C ; normales dép. 69 (Lyon) décembre 4,4 °C, annuelle 12,2 °C. **Politique — non trouvé** (mêmes sources cherchées). **Urbanisme / chantiers** : presse datée lue. **Saisonnalité** : normales mensuelles seulement.
- **50 000 scénarios — graine 3116641135** ; base 51 913 ; **médiane 52 020 ; P10 31 349 ; P90 73 015 ; pire 23 817 ; meilleur 86 361 ; probabilité sous seuil 49,8 %**.
  - **Sensibilité** : Revenu IRIS **91,2 %** (0,54 → 1,61 ×) ; travaux 16,2 % ; population 5,4 % (-0,32 → +0,84 %/an) ; eau 0 % ; météo 0 % (0 événement prévu sur 5 j).
  - **Avant / après** : 51 913 → **47 775 (-8 %)**. DVF « inconnu », exclu du tirage.

## 2. Hors France — Sydney (appel réel prod `POST /api/ai/contexte-decisif`)

- 200 OK, **3 / 8 sous-requêtes**, 95 ms ; pays non déterminé (aucun département).
- **Météo — trouvé** par connecteur mondial Open-Meteo Forecast : 15,3 °C (source publique mondiale, 2026-12-24).
- **Urbanisme, chantiers, politique, saisonnalité, inégalités, eau — non trouvés**, avec source cherchée adaptée au pays : registre d'urbanisme local / portail open data du pays ; opérateurs GTFS-RT / OSM / presse ; commission électorale ou open data du pays ; recensement national / portail local ; portail open data du pays / web. Aucun connecteur français (Hub'Eau, Vigicrues, IRIS, RNE) n'est appliqué.
- **50 000 scénarios — graine 810867993** : seuls les paramètres à donnée entrent (événement météo prévu, probabilité observée) ; population, IRIS, DVF, hauteur d'eau, travaux = « inconnu » et exclus du tirage. Médiane 530 000 ; P10 503 500 ; P90 530 000 ; sensibilité météo 3 %.
- Questions reformulées avec « Sydney » et raisonnement propre (aucune question figée).

## 3. Budget et garde-fous

- Invocation 3 séparée, plafond 8 sous-requêtes (reste 6 utilisées à Sedan/Lyon : Open-Meteo Forecast 1, normales statiques 1, IRIS statique 1, Vigicrues statique 1, Hub'Eau stations 1, Hub'Eau observations 1). Comptes par source et par agent dans `contexte.comptes`.
- Invocations 1 (moteur, ≤10) et 2 (équipe, ≤10) inchangées ; budget étape 74 tenu ; aucun `[BUDGET]` / `Too many subrequests`.
- Tests : `tests/atlas-etape75-contexte-decisif.test.mjs` (6 tests : rôles sans pays codé, Sedan, 50 000 rejouable identique, Sydney hors France, Lyon arrondissements, route+UI) + étapes 71–74 verts ; `npm run lint:atlas` OK ; `npm run build` OK (244 assets, 13 848 sources).
- Commits : brique module+route+test, brique écran+client, puis correctifs eau `code_entite`, IRIS zéro/arrondissements, paramètres inconnus, hors France.

## 4. Ce qui reste bloqué / manque

- **Politique** : RNE / jeux électoraux non branchés dans le Worker (fichier national lourd) → « non trouvé » dit à chaque dossier français.
- **Urbanisme** : Sitadel2, ANRU, PLU/GPU non interrogés (presse datée seule ; PLU présent quand le moteur dossier le fournit).
- **Chantiers** : pas de GTFS-RT / OSM travaux branchés ; presse datée seule, durée/emprise non extrapolées.
- **Météo** : vigilance officielle non branchée (seule la prévision mondiale Open-Meteo et les normales climatiques maille département).
- **Saisonnalité** : aucune série mensuelle commerciale réelle branchée (normales thermiques mensuelles seulement, dites comme telles).
- **Projections** : population = prolongement 5 ans des taux PMUN observés ; pas de projections officielles Omphale/PIB/trafic/génie civil branchées ; eau = hauteur observée récente (min/max), pas de scénario Explore2/Drias.
- **Hors France** : seules les sources mondiales (Open-Meteo, presse) répondent ; aucun connecteur local n'est découvert automatiquement (CKAN/web non branché en aval) → non trouvé explicite.
- **Temps 50 000 tirages** : affiché `< 1 ms` en prod car l'horloge Worker est arrondie à la ms (52 ms mesurés en local Node) ; non contourné artificiellement.
- DVF absent pour Sedan et Lyon dans le dossier d'équipe → paramètre « inconnu » exclu du tirage.
