# Audit France — étape 8, les 126 couches de `public/data/layers/`

Date de l'audit : 16 décembre 2026. Périmètre : les 126 entrées de
`public/data/layers/index.json`, les sources du build (`scripts/fetch-*.mjs`,
`scripts/france/*.mjs`, `services/pipeline/atlas/france/*.mjs`) et les
référentiels de preuve.

Méthode : chaque couche est chargée depuis son fichier ou ses morceaux ; un
objet est compté français s'il vient d'une couche France dédiée, ou si sa
géométrie ou son point coupe le polygone France de Natural Earth 1:10m
(`.gev/step8/ne_10m_admin_0_countries.geojson`). Les lignes françaises sont
vérifiées sur `parts` : au moins deux sommets par tronçon, nombre de sommets
égal à `vertices`, aucun objet remplacé par un point, aucun morceau tronqué.
Les sources officielles sont comparées quand elles sont ouvertes :
Géorisques WFS, IGN BD TOPO WFS (`data.geopf.fr`), OpenFlights, BAN, DVF,
cadastre Etalab, Paris Open Data, Bâle.

## Corrections de l'étape (avant → après)

| Sujet | Avant | Après | Preuve |
| --- | --- | --- | --- |
| Manifeste `france-georisques` | absent (`france-georisques.parts.json` ignoré par `.gitignore`) ; couche illisible | restauré depuis les 13 morceaux : 116 206 zones, 255 228 297 o, jusqu'à 20 971 363 o par morceau, un `sha256` par morceau, 9 couches, `byRisk` 36 830 naturel + 79 376 technologique, 11 516 755 sommets ; testé | `public/data/layers/france-georisques.parts.json` ; `tests/atlas-step8.test.mjs` ; `.gitignore` porte l'exception |
| `france-rail` sourceUrl | `typeNames=BDTOPO_V3:cours_d_eau` dans l'en-tête | `typeNames=BDTOPO_V3:troncon_de_voie_ferree` ; le script utilise `sourceUrlFor(typeName)` | `france-rail.parts.json` ; `scripts/fetch-france-lines.mjs` ; WFS live : 104 400 tronçons |
| `france-rail` contrôle de compte | tolérance 0,5 % (`features.length < total * 0.995`) | égalité exacte avec le nombre annoncé, sinon erreur | `scripts/fetch-france-lines.mjs` |
| `trajets` France | 2 073 arcs français ; 892 lignes OpenFlights sans aéroport localisé | 2 098 arcs français (+25) ; 36 936 couples ; 861 lignes sans aéroport localisé ; 4 aéroports complétés (MLH 19, CFK 2, MCM 2, TZL 2) avec preuve complète ; 0 ligne française sans point | `data/france/trajets-completions.json` ; `scripts/fetch-trajets.mjs` ; `trajets.parts.json` ; OurAirports `airports.csv` (domaine public), lignes CSV 4226/2068/30153/4470 |
| `fr-dvf-sales` métadonnées des mailles | `DVF 2014–2026` sur 25 839 points | `DVF 2021–2026` ; le script prend `annees[0]` au lieu de 2014 codé en dur | `public/data/layers/fr-dvf-sales.json` ; `scripts/france/dvf-assembler.mjs` |
| `france-dvf/index.json` | `ok: false` | `ok: true` après contrôle des 582 morceaux présents ; le script vérifie présence + échecs | `public/data/layers/france-dvf/index.json` ; `scripts/france/dvf-morceaux.mjs` |
| Fiches `fr-ban-adresses`, `fr-cadastre-parcels`, `fr-gtfsrt-vehicles`, `fr-georisques-risks` | `data/qualification` décrivait 976 seul/12 000 adresses, 5 000 parcelles Montpellier, 187 véhicules, et `count=380 033` | deux copies identiques, comptes mesurés (26 056 276 adresses/102 départements, 94 796 585 parcelles/101 départements, 28 véhicules au snapshot 2026-12-12T23:11:23Z, 54 439 mailles et 380 033 zones) ; `cadastre-fiche.mjs` lit l'index au lieu d'un texte figé | `data/qualification/fr-*.json`, `services/pipeline/qualification.fiches/fr-*.json`, `data/qualification/index.json` (sha256) |
| `docs/france/GEORISQUES.md` | `count = 380 033` pour `fr-georisques-risks` | `count = 54 439` mailles, `zones = 380 033`, `posed = 263 827` | `docs/france/GEORISQUES.md` |
| `country-centroids.json` orphelin | fichier ignoré dans `public/data/layers/`, faisait échouer un test de relevé | déplacé hors de `public/data/layers/` (`.gev/step8/`) | contrôle des relevés |

## Tableau France par couche (après corrections)

| Couche | Source France | Posés / dessinés | Sans point ou dérivés | Lignes et complétude | Statut / preuve |
| --- | ---: | ---: | ---: | --- | --- |
| `fr-ban-adresses` | 26 056 276 adresses (102 fichiers, 102 départements) | 1 242 127 mailles de 501 m (0,0045°) en 5 morceaux, 91 041 955 o + index 29 677 o ; 26 056 276 points exacts dans le magasin compact `ban` (non versionné) | 0 sans coordonnée ; 0 dérivé | grille et index complets ; 0 département en échec | source lue le 2026-12-13 ; magasin exact absent de ce workspace, non revérifié localement |
| `fr-cadastre-parcels` | 94 796 585 parcelles (101 départements ; 975 : archive 404) | 94 796 585 parcelles, 1 447 morceaux Release, 29 374 007 656 o ; index 165 844 mailles | 0 sans géométrie ; 0 dérivé | chaque morceau porte son `sha256` ; géométrie entière dans l'index | 101/101 départements publiés ; docs/france/CADASTRE.md |
| `fr-dvf-sales` | 22 080 857 lignes, 21 588 439 ventes géolocalisées (97 départements, 2021 S2–2026 S1) | 21 588 439 ventes en 25 839 mailles de 0,05° (4 610 449 o) | 0 point exact ; 492 418 lignes source sans coordonnée, publiées à part par commune (5 morceaux, 101 109 282 o) | somme des mailles = 21 588 439 ; aucune ligne posée à (0,0) | 57, 67, 68, 976 absents de la source ; `france-dvf/index.json` `ok:true` |
| `fr-georisques-risks` | 380 033 zones (9 couches) | 263 827 zones ponctuelles groupées en 54 439 mailles de 0,02° ; polygones : 116 206 dans `france-georisques` | 0 dérivé ; 1 anomalie source [0,0] corrigée (preuve geo.api.gouv.fr, CP 61340) | `count` = 54 439 mailles, `zones` = 380 033, `posed` = 263 827 | `fr-georisques-risks.json` ; preuve dans `anomalies` |
| `fr-gtfsrt-vehicles` | snapshot Atoumod dynamique | 28 véhicules (Normandie) au 2026-12-12T23:11:23Z | 0 sans coordonnée ; 0 dérivé | 28 points | flux dynamique ; 187 à 17:40Z le même jour, documenté dans la fiche |
| `fr-paris-public-parking` | 125 parkings (source live vérifiée 125, HTTP 200) | 125 | 0 | points | source Ville de Paris |
| `fr-paris-schools` | 362 écoles (source live vérifiée 362, HTTP 200) | 362 | 0 | points | source Ville de Paris |
| `basel-climate-fr` | 198 objets Bâle tous pays, dont 2 stations françaises | 2 | 0 | points | 2/2 vérifiés live |
| `rivers` | Natural Earth 1 455 lignes ; 23 objets français ; IGN `cours_d_eau` 155 748 sections | 23 lignes françaises, dont Loire complétée OSM relation/132818 (292 tronçons, 10 788 sommets) | 0 point ; 0 dérivé | 23/23 lignes complètes, chaque `parts` ≥ 2 sommets ; aucun écart `vertices` | source officielle IGN : 155 748 sections non publiées faute de taille (`france-waterways`) |
| `lakes` | Natural Earth 1 355 polygones ; 1 français (Lac Léman) ; IGN `surface_hydrographique` 992 259 | 1 polygone français fermé | 0 point ; 0 dérivé | anneau complet | source officielle IGN non publiée faute de taille (`france-lakes`) |
| `canals` | Wikidata Q12284+P402 : 1 228 lignes → 1 226 clés uniques ; 48 français | 48 lignes françaises | 0 sans géométrie ; 0 dérivé | 48/48 lignes complètes ; 0 HTTP 410 après les 9 réparations OSM | `canals.json` : `Objets Wikidata` 1 228, `Canaux lus` 1 226 (2 clés QID/OSM dupliquées), `Canaux sans géométrie` 0 |
| `france-rail` | IGN BD TOPO WFS : 104 400 tronçons | 104 400 lignes (4 morceaux, 70 950 003 o, 1 179 755 sommets, 43 667,892 km) | 0 sans point ; 0 dérivé | 104 400/104 400 lignes complètes ; sourceUrl corrigée ; WFS live : 104 400 | `france-rail.parts.json` + test de 104 400 objets |
| `trajets` | OpenFlights 67 663 lignes → 36 936 couples ferries ; France : 2 098 arcs | 2 098 arcs français, chacun 33 sommets (dont 25 arcs appuyés sur 4 aéroports complétés) | 2 098 arcs dérivés des extrémités (règle documentée) ; 0 sans point | 2 098/2 098 lignes complètes ; 0 ligne française sans aéroport localisé | 861 lignes non françaises restent sans point (aéroports absents d'OpenFlights) ; preuve `data/france/trajets-completions.json` |
| `france-georisques` | Géorisques WFS : 380 033 zones, dont 116 206 polygones | 116 206 polygones (13 morceaux, 255 228 297 o, 11 516 755 sommets) | 0 sans point ; 0 dérivé | 116 206/116 206 polygones, 123 676 anneaux fermés, aucun anneau tronqué ; manifeste restauré | WFS paginé par STARTINDEX ; `france-georisques.parts.json` + test |
| `flights` | snapshot live 1 375 aéronefs | 9 en France | 0 dérivé | points | source dynamique, lecture au snapshot |
| `gps-jamming` | 48 631 cellules H3 | 337 cellules françaises | 337 dérivées (centroïde de maille, preuve) | points de maille | aucune coordonnée exacte publiée par la source |
| `renewable-installations` | 34 936 installations | 2 150 en France | 0 | points | aucune troncature |
| `disease-outbreaks` | 3 212 enregistrements, 201 points pays | 2 points français : France (68 titres) + Guadeloupe (1) | 2 dérivés (pays OMS / lieu géocodé, preuves) | points | 0 fiche française bloquée |
| `spaceports` | 99 | 1 | 0 | point | — |
| `central-banks` | 87 | 1 | 0 | point | — |
| `stock-exchanges` | 80 | 3 | 0 | points | — |
| `nuclear` | 195 | 18 | 0 | points | — |
| `happiness` | 144 | 1 | 0 | point | — |
| `displacement` | 6 198 enregistrements, 304 points pays | 18 enregistrements France/Guyane → 6 points dérivés (France + repli pays d'asile) | 6 dérivés documentés | points | origine sans point Natural Earth : règle de repli appliquée |
| `minerals` | 304 630 | 386 en France | 0 | points | étape 7 : 9 résolus, 2 bloqués non français |
| `sanctions-eu` | 70 pays | 1 point France (agrégat pays) | 1 dérivé | point pays | liste de sanctions : pas d'objet localisé, point pays de règle |
| `bases` | 13 039 | 3 842 en France | 35 dérivés (centre pays P17 France) | points | 35 fiches sans P625/P131 : règle pays appliquée, preuves `pays` présentes |
| `nuclear-plants` | 373 | 24 | 0 | points | — |
| `accelerators` | 173 | 9 | 3 dérivés (centre pays P17) | points | règle pays, preuve présente |
| `trade-routes` | 4 793 | 5 | 1 dérivé (pays) | points | règle pays, preuve présente |
| `waterways` | 66 137 | 516 en France | 56 dérivés (centre pays P17) | points | règle pays, preuve présente |
| `world-ports` | 3 807 | 46 | 0 | points | — |
| `statistical-observations` | 127 591 observations, 15 points pays | 1 point France (26 451 observations) | 1 dérivé (centre pays Natural Earth) | point pays | agrégat par pays |
| `ckan-swiss` | 5 000 points suisses | 0 objet français | — | points | 207 points suisses autour de Genève tombent dans le polygone Natural Earth 1:10m par simplification de frontière ; aucun objet français (source CH) |

Les 92 autres couches de l'index ne contiennent aucun objet français (ou ne
sont pas géographiques). Aucune géométrie invalide et aucun écart
`vertices`/`parts` détecté sur les 126 couches chargées.

## Trous français nommés, causes et tentatives

1. **`france-waterways` non publiée** — source ouverte IGN BD TOPO WFS
   (`BDTOPO_V3:cours_d_eau`), HTTP 200, Licence Ouverte 2.0, sans clé.
   Comptage officiel live : **155 748** objets. Tentative : première page WFS
   de 5 000 objets lue et compactée par `readGeometryObject` : 47 673 826 o
   bruts, 45 841 319 o compacts, soit 9 168 o/objet ; extrapolation
   **≈ 1,43 Go** pour la couche entière, très au-dessus du plafond de 120 Mo du
   script et du dépôt. Aucun fichier partiel n'est écrit.
2. **`france-lakes` non publiée** — source ouverte IGN BD TOPO WFS
   (`BDTOPO_V3:surface_hydrographique`), HTTP 200, Licence Ouverte 2.0, sans
   clé. Comptage officiel live : **992 259** objets. Échantillon 5 000 :
   10 503 173 o bruts, 5 107 293 o compacts, 1 021 o/objet ; extrapolation
   **≈ 1,01 Go**, au-dessus du plafond de 120 Mo.
3. **`france-roads` non publiée** — source ouverte IGN BD TOPO WFS
   (`BDTOPO_V3:troncon_de_route`), HTTP 200, Licence Ouverte 2.0, sans clé.
   Comptage officiel live : **20 569 083** objets. Échantillon 5 000 :
   14 454 421 o bruts, 1 648 949 o compacts, 330 o/objet ; extrapolation
   **≈ 6,78 Go**, hors plafond et hors dépôt (2,4 Go déjà sur disque).
4. **Limites administratives linéaires France** — aucune couche `limites`
   France n'existe dans les 126 ni dans les sources du build ; non tentée.
   Les zones de risque (`france-georisques`, 116 206 polygones) sont, elles,
   complètes et fermées.
5. **`fr-dvf-sales`, 492 418 ventes sans coordonnée** — la source DVF ne
   publie ni latitude ni longitude pour ces lignes ; elles sont comptées et
   publiées par commune dans `france-dvf/sans-coordonnee.parts.json`
   (5 morceaux, 101 109 282 o), jamais posées à (0,0). Un géocodage à la
   commune serait un point de zone, pas la vente ; non fait ici.
6. **DVF, départements absents de la source** — 57, 67, 68 (livre foncier) et
   976 ne sont pas publiés par DVF ; ce n'est pas une coupe de la couche.
7. **Cadastre, 975 sans archive** — Etalab répond HTTP 404 pour
   `cadastre-975-departements.geojson.gz` ; 975 est une collectivité sans
   archive publiée. Les 101 départements publiés sont tous posés.
8. **BAN, points exacts hors dépôt** — les 26 056 276 points exacts vivent dans
   le magasin compact `.gev` non versionné ; ce workspace ne contient pas
   `.gev/pipeline/atlas/ban` et la grille statique (1 242 127 mailles) est la
   seule partie versionnée. Tentative de relecture non faite (102 CSV, plusieurs
   gigaoctets) ; l'index et les 5 morceaux de grille sont complets et cohérents.
9. **`trajets`, 861 lignes sans aéroport localisé (monde)** — OpenFlights
   `routes.dat` donne un identifiant vide pour certains aéroports ; les lignes
   françaises concernées (MLH, CFK, MCM, TZL) ont été complétées par OurAirports
   avec preuve (URL, extrait CSV, lieu, précision, chemin) ; il reste 861 lignes
   sans point dont aucune n'a d'extrémité française.
10. **Objets français dérivés des couches mondiales** — `bases` 35,
    `waterways` 56, `accelerators` 3, `trade-routes` 1 sont posés au centre du
    pays P17 selon la règle de l'étape 6, avec preuve complète dans chaque
    point ; `gps-jamming` 337 mailles, `disease-outbreaks` 2 points pays,
    `displacement` 6 points, `sanctions-eu` 1 point pays,
    `statistical-observations` 1 point pays sont des agrégats de zone ou de
    pays documentés. Aucun n'est un objet français sans point ni preuve.
11. **`canals`, 2 lignes Wikidata en plus des 1 226 canaux lus** — la requête
    Q12284+P402 rend 1 228 lignes, dont 2 clés `QID:osm` dupliquées (dédoublées
    par le script) ; 0 canal sans géométrie. Aucun canal français manquant.

## Preuves de géocodage ajoutées pour `trajets`

`data/france/trajets-completions.json` porte les 4 aéroports absents
d'OpenFlights, chacun avec URL, extrait CSV, lieu, précision et chemin :

| Code | Ligne OurAirports | Lieu | Coordonnées | Preuve |
| --- | --- | --- | --- | --- |
| `MLH` | id 4226, ident LFSB, keywords « MLH, EAP, LSZM, Bâle, Basle » | Bâle / Mulhouse, FR-GES, France | 47.60068, 7.521117 | `airports.csv` ligne 4226 |
| `CFK` | id 2068, ident DAOI, iata_code CFK | Chlef, DZ-02, Algérie | 36.216614, 1.341114 | `airports.csv` ligne 2068 |
| `MCM` | id 30153, ident LNMC, iata_code MCM | Fontvieille, Monaco | 43.725798, 7.419673 | `airports.csv` ligne 30153 |
| `TZL` | id 4470, ident LQTZ, iata_code TZL | Tuzla, Bosnie-Herzégovine | 44.459858, 18.723627 | `airports.csv` ligne 4470 |

URL : `https://davidmegginson.github.io/ourairports-data/airports.csv`
(OurAirports, domaine public, HTTP 200, 12 734 282 o le 2026-12-16). Chaque arc
complété porte le champ `proof` (kind, url, excerpt, source, location,
precision, path, checkedAt) dans son objet de couche.

## Fichiers modifiés

- `public/data/layers/france-georisques.parts.json` (restauré) ;
  `public/data/layers/france-rail.parts.json` (sourceUrl) ;
  `public/data/layers/fr-dvf-sales.json` (méta 2021–2026) ;
  `public/data/layers/france-dvf/index.json` (`ok:true`) ;
  `public/data/layers/trajets.parts.json` + `trajets.part-*.json` ;
  `public/data/layers/index.json` (ligne `trajets`).
- `data/france/trajets-completions.json` (preuves de géocodage).
- `scripts/fetch-france-lines.mjs`, `scripts/fetch-trajets.mjs`,
  `scripts/france/cadastre-fiche.mjs`, `scripts/france/dvf-assembler.mjs`,
  `scripts/france/dvf-morceaux.mjs`.
- `data/qualification/fr-*.json`, `data/qualification/index.json`,
  `services/pipeline/qualification.fiches/fr-*.json`.
- `.gitignore`, `docs/france/GEORISQUES.md`, ce document.
- `tests/atlas-step8.test.mjs`.
