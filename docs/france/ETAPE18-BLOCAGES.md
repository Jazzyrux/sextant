# Étape 18 — blocages France, avant / après (17 décembre 2026)

Aucune ligne n'est écartée sans être comptée ; chaque blocage restant porte sa
cause chiffrée et sa source.

| Blocage (avant) | Traitement étape 18 | Après |
| --- | --- | --- |
| DVF 492 418 ventes sans coordonnée | `scripts/france/dvf-deriver.mjs` : centre de commune `geo.api.gouv.fr` (`anciensCodes`, arrondissements, outre-mer), champs `derived`, `derivedMethod: "commune-center"`, `positionBasis` | **492 418 dérivées, 0 écartée, 0 commune manquante** ; 9 morceaux, 182 993 616 o |
| DVF départements 57, 67, 68, 976 absents | contrôle des 6 fichiers enrichis et des archives | **0 ligne sur 20 060 182 lues**, archives **404** ; documenté dans `france-dvf/index.json` (`missingDepartments`) — blocage source confirmé |
| Entreprises HTTP 429 en zone dense | retry 429/5xx avec `Retry-After` borné (2 s), découverte dynamique `commune`/`postcode`, repli OpenAPI `/search` par commune via `resolveCommunes` | mesure Bordeaux : **2 objets** (4 lus, 1 page, 15 637 o), 0 blocage |
| Permis 503 zone dense + CSV | `/datafiles/{rid}/csv?millesime=…&COMM=eq:{code}` prioritaire (1 requête par ressource/commune), en-têtes d'origine conservés, repli `/rows` | zone dense `0.0,44.75,0.03,44.78` : **151 lus / 35 pages / 7 placés dans la bbox**, 0 non localisé, localisation 151/151 (cadastre 124, géocodage 2, dérivés 25) |
| Permis Ruch `ZO 298`, `ZO 302` sans parcelle | lieu-dit rural sans géocodage posé au centre de commune avec `derived`, `derivedMethod`, `positionBasis` ; une adresse précise de rue qui retombe au centre reste refusée (`coarseGeocode`) | Ruch : **2 permis dérivés** (`03336124F0006` ZO 298, `0333612600001` ZO 302), 0 écarté |
| Cadastre 975 | aucune archive Etalab (404), WFS 0 parcelle | **nommé `missing` + `blocked`** dans `index.json` et `etat.json`, non publié |
| Repli local cadastre 975 / grosse couche | `readLocalFallback` remplace `push(...rows)` par des boucles | **165 844 points lus sans `RangeError`**, HTTP 200 |
| Magasin BAN `.gev` | manifeste `storeReproducible`, `storeCommand`, `storeVerifyCommand`, `storeSchema` ; `scripts/ban-verify.mjs` ; `npm run ban:verify` | **vérification OK** (5 morceaux, 26 056 276 adresses, 102 départements) ; magasin local absent (`store.present:false`), reproductible par `npm run ban:build` |
| Limites administratives linéaires | 4 niveaux WFS Admin Express découverts par titre : département, région, EPCI, commune, `asLines: true`, alias `limites-*` | **régions 10/10, départements 14/14, EPCI 8/8, communes 1/1** ; 100 nbval par couche (700 tirages) ; `geometryKind: "line"` |
| 861 trajets sans aéroport | index OurAirports (iata, ident, local_code, gps_code, keywords, fermés en dernier), preuves CSV dans `proof` | **0 ligne sans aéroport**, 31 lignes localisées par complément, 4 aéroports complétés, 861 lignes rapprochées, 200 aéroports OA ; 37 595 objets, 4 morceaux, 70 960 924 o |
| 2 minéraux MRDS 10400236/10400237 | maintenus bloqués avec cause : notice sans nom/pays/coordonnée, WFS `ms:mrds` absent, géométrie ArcGIS copiée de 10400234 | **2 blocages nommés** ; 304 630 placés + 2 bloqués = 304 632, aucune ligne écartée |
| Plafonds 6 points / 500 adresses | `DEFAULT_MAX_MATRIX_POINTS` et `MAX_TOUR_POINTS` portés à **50**, `DEFAULT_MAX_GEOCODE` à **5 000** | plafond explicite avant tout appel réseau ; au-delà, `ZoneFluxError` chiffrée (`limit.maxPoints=50`, `limit.maxGeocode=5000`) |
| Taxis/VTC sources cassées | source OSM Overpass ajoutée (miroir `overpass.openstreetmap.fr`), `blockedSources` chiffre chaque source fermée, VTC inchangé | **16 sources, 4 138 points** (dont OSM 1 626, 4 étrangères 709, 34 dérivés) ; `blockedSources` 5, `liftedSources` 1 ; le.taxi ENOTFOUND, Lille HTML 200, data.gov.il 403, OpenSky sans jeu taxi/quota 0/0, GFW jeton requis ; VTC 0/0/71 ; Anglet 404 = erreur comptée |

## Limites techniques restantes

- DVF 57/67/68/976 : source absente (archive 404), aucune donnée inventée.
- Cadastre 975 : source absente (archive 404, WFS 0).
- MRDS 10400236/10400237 : notices sans nom, pays ni coordonnée ; WFS `ms:mrds` absent ; géométrie ArcGIS copiée.
- VTC : aucune source ouverte géolocalisée sur 71 jeux examinés ; taxis : 5 sources fermées listées ci-dessus.
- BAN `.gev` : magasin local non présent dans la VM, reconstructible par `npm run ban:build`.
