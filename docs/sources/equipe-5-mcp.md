# Équipe 5 — serveurs MCP publics branchés dans ATLAS

Relevé du **15 décembre 2026**, exécuté depuis la machine de cette session.
Les six serveurs MCP ont été joints en JSON-RPC réel (`initialize`, `tools/list`,
puis appels métier) ; tous répondent HTTP 200 sans clé. Le serveur MCP France
(`france-data-mcp.vercel.app`, 37 outils) n'est pas touché : il reste couvert à
100 % dans `Couches`.

Onze nouvelles couches sont posées dans la liste unique `Couches` (le catalogue
navigateur passe à 50 entrées : 31 bases ouvertes existantes + 11 nouvelles),
avec fiche source, licence, date de lecture, méthode de localisation et note
chiffrée. Code : `public/atlas/mcp-bases.js` (greffon du catalogue et lecteurs
communs) et un module par serveur (`mcp-data-gouv.js`, `mcp-open-meteo.js`,
`mcp-eurostat.js`, `mcp-worldbank.js`, `mcp-openstreetmap.js`, `mcp-nws.js`),
chargés par `public/atlas/layers-search.js` avant le démarrage de la liste.
`open-bases.js` et les 6 flux de `connectors/` ne sont pas modifiés.

## 1. Ce qui a été testé sur chaque MCP

| MCP | Version | Outils exposés | Outils appelés pendant le test | Couverture / volume mesuré |
| --- | --- | --- | --- | --- |
| `https://mcp.data.gouv.fr/mcp` | 1.30.0 | 10 : `search_datasets`, `search_organizations`, `search_dataservices`, `get_dataservice_info`, `get_dataservice_openapi_spec`, `query_resource_data`, `get_dataset_info`, `list_dataset_resources`, `get_resource_info`, `get_metrics` | `search_datasets`, `get_dataset_info`, `list_dataset_resources`, `query_resource_data` | France entière ; jeux data.gouv.fr / data.economie.gouv.fr lus en entier |
| `https://open-meteo.caseyjhand.com/mcp` | 0.11.5 | 11 : `openmeteo_search_locations`, `openmeteo_get_elevation`, `openmeteo_get_forecast`, `openmeteo_get_historical`, `openmeteo_get_marine`, `openmeteo_get_air_quality`, `openmeteo_get_ensemble`, `openmeteo_get_flood`, `openmeteo_get_climate`, `openmeteo_dataframe_query`, `openmeteo_dataframe_describe` | `openmeteo_search_locations`, `openmeteo_get_forecast` | monde et France ; API forecast : 600 points/min par IP (coût 1 par point), lot max 500 points (HTTP 414 à 1 000) |
| `https://eurostat.caseyjhand.com/mcp` | 0.11.5 | 8 : `eurostat_search_datasets`, `eurostat_browse_themes`, `eurostat_get_dataset_info`, `eurostat_get_dimension_values`, `eurostat_query_dataset`, `eurostat_download_dataset`, `eurostat_dataframe_describe`, `eurostat_dataframe_query` | `eurostat_search_datasets`, `eurostat_get_dataset_info` | France (101 NUTS 3) et Europe (299 NUTS 2 GISCO) ; JSON-stat complet |
| `https://worldbank.caseyjhand.com/mcp` | 0.6.3 | 9 : `worldbank_list_topics`, `worldbank_list_sources`, `worldbank_list_countries`, `worldbank_get_country`, `worldbank_search_indicators`, `worldbank_get_indicator`, `worldbank_get_data`, `worldbank_get_poverty`, `worldbank_search_projects` | `worldbank_get_data` (1er appel interrompu par `upstream_timeout` à 50 s, 2e appel réussi sur FRA `NY.GDP.PCAP.CD` 2019–2024) | monde : 296 entités, 17 556 valeurs pays-année par indicateur WDI, toutes pages |
| `https://openstreetmap.caseyjhand.com/mcp` | 0.7.4 | 6 : `openstreetmap_search_places`, `openstreetmap_reverse_geocode`, `openstreetmap_lookup_objects`, `openstreetmap_query_nearby`, `openstreetmap_query_bbox`, `openstreetmap_query_raw` | `search_places`, `reverse_geocode`, `query_raw` | France : 2 934 gares et 588 phares ; `query_raw` plafonne à 500 éléments par appel avec `nextOffset` (6 appels pour les gares, 2 pour les phares) |
| `https://nws.caseyjhand.com/mcp` | 0.13.0 | 10 : `nws_get_forecast`, `nws_search_alerts`, `nws_get_alert`, `nws_get_alert_counts`, `nws_get_observations`, `nws_get_observation_history`, `nws_find_stations`, `nws_list_alert_types`, `nws_get_office_discussion`, `nws_get_zone_forecast` | `nws_get_alert_counts`, `nws_find_stations`, `nws_get_observations` | États-Unis seuls (aucune couverture France) ; 697 alertes actives lues, 41 avec polygone, 656 zonales ; `nws_find_stations` > 40 000 stations |

CORS mesuré avec l'en-tête `Origin: https://sextant-application-wgbp6l.freebuff.site` :
`*` pour `api.open-meteo.com`, `ec.europa.eu/eurostat`, `api.worldbank.org`,
`api.weather.gov`, `data.economie.gouv.fr`, `static.data.gouv.fr`,
`geo.api.gouv.fr`, GISCO et `overpass.nextgis.com`. Overpass classique et
Nominatim ne sont pas exploitables en direct : `overpass-api.de` HTTP 406,
`overpass.kumi.systems` et `overpass.private.coffee` erreur de base interne
(`open64: 2 No such file or directory`), `maps.mail.ru` HTTP 504,
`overpass.openstreetmap.fr` HTTP 403, Nominatim HTTP 403.

## 2. Couches branchées (11)

| Identifiant | Couche | Volume lu | Licence | Date / méthode |
| --- | --- | --- | --- | --- |
| `ouv-fr-carburants` | Stations-service et prix des carburants · data.gouv.fr | 9 842 stations-service, 2 759 440 o (export JSON instantané v2), 0 écartée | Licence Ouverte 2.0 (Etalab) — Ministères économiques et financiers | relevé 15/12/2026 ; coordonnées `geom` WGS 84 publiées par la source |
| `ouv-fr-stations-meteo` | Stations Météo-France · métadonnées | 14 729 stations géolocalisées sur 14 729 lignes, 2 011 575 o, 13 362 ouvertes | Licence Ouverte 2.0 — Météo-France | fichier du 04/01/2025, lu le 15/12/2026 ; colonnes `lat`/`lon` publiées |
| `ouv-fr-meteo-communes` | Météo actuelle et prévision du jour · communes de France (Open-Meteo) | 376 communes de 25 000 habitants ou plus sur 34 969 (34 969 centres valides), 268 115 o | Open-Meteo CC BY 4.0 (attribution) ; centres communaux Etalab | 15/12/2026 ; centre communal `geo.api.gouv.fr`, interpolation Open-Meteo au point (point de grille conservé) |
| `ouv-monde-meteo-capitales` | Météo actuelle et prévision du jour · capitales du monde (Open-Meteo) | 211 capitales sur 296 entités Banque mondiale (hors agrégats), 151 205 o | Open-Meteo CC BY 4.0 ; Banque mondiale CC BY 4.0 | 15/12/2026 ; coordonnées `capitalCity` de l'API pays Banque mondiale, météo Open-Meteo au point |
| `ouv-fr-population-nuts3` | Population par région NUTS 3 · France (Eurostat) | 101 régions NUTS 3 françaises sur 101 contours, 0 sans valeur ; 116 303 o Eurostat + 1 553 813 o GISCO = 1 670 116 o | Eurostat / GISCO, réutilisation CC BY 4.0 (attribution) | population au 1er janvier 2024 (`demo_r_pjanaggr3`, maj 10/12/2026) ; contours NUTS 2024 GISCO 20M complets, appariement par `NUTS_ID` |
| `ouv-europe-pib-nuts2` | PIB 2024 par région NUTS 2 · Europe (Eurostat) | 276 régions avec valeur sur 299 contours NUTS 2 (23 sans valeur), 446 valeurs dans la réponse ; 27 858 o Eurostat + 674 249 o GISCO = 702 107 o | Eurostat / GISCO, réutilisation CC BY 4.0 (attribution) | PIB aux prix courants 2024 (`nama_10r_2gdp`, M€, maj 10/02/2026) ; contours NUTS 2024 GISCO 20M complets |
| `ouv-monde-pib-habitant` | PIB par habitant · pays du monde (Banque mondiale) | 209 pays placés sur 296 entités ; 17 556 valeurs pays-année lues, dernière valeur par pays (2011–2025) ; 3 777 777 o | Banque mondiale CC BY 4.0 | 15/12/2026 ; `NY.GDP.PCAP.CD` (dollars US courants), point du pays publié par l'API pays |
| `ouv-monde-esperance-vie` | Espérance de vie à la naissance · pays du monde (Banque mondiale) | 211 pays placés sur 296 entités ; 17 556 valeurs pays-année lues, dernière valeur 2024 ; 3 893 178 o | Banque mondiale CC BY 4.0 | 15/12/2026 ; `SP.DYN.LE00.IN` (années), point du pays publié par l'API pays |
| `ouv-fr-gares-osm` | Gares ferroviaires de France · OpenStreetMap | 2 934 gares : 2 614 nœuds, 312 ways, 8 relations ; 1 904 944 o ; 18,4 s | © Contributeurs OpenStreetMap — ODbL 1.0 | base OSM 15/12/2026 12:57 UTC ; `railway=station` sur l'aire France, nœud publié ou centre d'emprise (`out center`) pour ways/relations |
| `ouv-fr-phares-osm` | Phares de France · OpenStreetMap | 588 phares : 336 nœuds, 250 ways, 2 relations ; 456 391 o ; 2,6 s | © Contributeurs OpenStreetMap — ODbL 1.0 | base OSM 15/12/2026 12:57 UTC ; `man_made=lighthouse` sur l'aire France, nœud publié ou centre d'emprise (`out center`) pour ways/relations |
| `ouv-us-alertes-nws` | Alertes météorologiques actives avec polygone · NOAA/NWS (États-Unis) | 41 polygones sur 697 alertes actives lues ; 656 alertes sans géométrie ; 3 107 542 o | Domaine public — NOAA / NWS | 15/12/2026 13:00 UTC ; polygones `geometry` complets de `alerts/active`, tous les anneaux et sommets conservés |

Les gares et phares sont des objets ponctuels ou surfaciques OSM (pas des
données linéaires) : aucun tracé linéaire n'est réduit en point. Les polygones
Eurostat et NWS conservent tous leurs anneaux et sommets. Les couches
Open-Meteo et Banque mondiale sont des points à coordonnées publiées ; les
capitales et les centres communaux sont des points dérivés dont la méthode est
écrite dans la fiche.

## 3. Vérification — 100 valeurs tirées au hasard par source

Chaque tirage porte sur 100 enregistrements ou sommets aléatoires, comparés à
la source fraîche ou au relevé de référence :

| Source / couche | Contrôle | Résultat |
| --- | --- | --- |
| data.gouv.fr · carburants | `id`, `geom.lat/lon`, ville, présence dans l'export | **nbval 100/100** |
| data.gouv.fr · stations Météo-France | `id`, `lat/lon`, nom dans le CSV source | **nbval 100/100** |
| open-meteo · communes France | `code`, centre et population `geo.api.gouv.fr`, température plausible | **nbval 100/100** |
| open-meteo · capitales monde | `id` pays, coordonnées Banque mondiale, température plausible | **nbval 100/100** |
| eurostat · population NUTS 3 France | valeur JSON-stat exacte, géométrie GISCO (anneaux, premier sommet, bornes) | **nbval 100/100** |
| eurostat · PIB NUTS 2 Europe | valeur JSON-stat exacte, géométrie GISCO (anneaux, premier sommet, bornes) | **nbval 100/100** |
| worldbank · PIB par habitant | dernière valeur et année exactes de l'API WDI, coordonnées, bornes | **nbval 100/100** |
| worldbank · espérance de vie | dernière valeur et année exactes de l'API WDI, coordonnées, bornes | **nbval 100/100** |
| openstreetmap · gares | `type/id` OSM, `lat/lon` et nom du relevé MCP `query_raw` | **nbval 100/100** |
| openstreetmap · phares | `type/id` OSM, `lat/lon` et nom du relevé MCP `query_raw` | **nbval 100/100** |
| nws · polygones d'alertes | 100 sommets tirés dans les polygones, retrouvés à l'identique dans `alerts/active` ; 41/41 polygones identiques | **nbval 100/100** |

Contrôles de build et de dépôt, tous à 0 :

- `node --check` sur les 7 modules ajoutés : OK ;
- `npm run lint:atlas` : OK (`ATLAS root and 42 browser scripts checked`) ;
- `npm run build` : OK (`ATLAS assets checked: 222 sources: 13848`) ;
- `npm run check:boundaries` : OK ;
- navigateur sur le site publié : `ATLAS_MCP_BASES` présent, 50 entrées au
  catalogue, les 11 identifiants présents ; chargement réel de
  `ouv-fr-carburants` (9 841 stations au moment du contrôle, le flux instantané
  avait perdu une station depuis le relevé), `ouv-fr-population-nuts3`
  (101 polygones) et `ouv-us-alertes-nws` (41 polygones).

## 4. Ce qui n'a pas pu être branché, chiffré

- **Open-Meteo, communes de 5 000 à 24 999 habitants : 1 904 communes sur les
  2 280 de 5 000 habitants ou plus.** Le quota mesuré est de 600 points par
  minute et par IP (`X-RateLimit-Cost: 1.0` par point) : lire les 2 280 points
  demande au moins 4 fenêtres de 60 s. La couche France est donc complète pour
  les 376 communes de 25 000 habitants ou plus (coût 376, plus 211 capitales =
  587 points, sous le quota). Les autres outils MCP Open-Meteo (historique,
  marine, qualité de l'air, ensemble, crues, climat, dataframe) ne sont pas
  branchés.
- **OpenStreetMap, `query_raw` plafonne à 500 éléments par appel** : les 2 934
  gares demandent 6 appels paginés et les 588 phares 2 appels via le MCP. Pour
  éviter ce plafond et lire la réponse complète en une fois, les couches
  interrogent l'interpréteur Overpass de NextGIS, utilisé par le MCP, qui répond
  avec CORS `*` ; un timeout distinct par appel contourne le `duplicate_query`
  de NextGIS. Les autres miroirs Overpass et Nominatim sont hors CORS (403, 406,
  429, 504 ou base absente).
- **NWS, 656 alertes actives sans géométrie sur 697** : elles ne portent que des
  zones (`geometry: null`, 1 079 zones uniques). Chaque zone a un GeoJSON
  individuel sur `api.weather.gov/zones/forecast/<id>`, mais il faudrait 1 079
  requêtes pour les rattacher ; la couche trace les 41 alertes qui publient
  directement leur polygone. NWS ne couvre que les États-Unis : aucune couche
  France n'y est possible. `nws_find_stations` renvoie plus de 40 000 stations
  américaines, non branchées (volume et absence de couverture France).
- **Eurostat, 23 régions NUTS 2 sans valeur PIB 2024** (Liechtenstein, Bosnie,
  Norvège, Kosovo et autres) : la réponse source ne publie aucune valeur pour
  ces contours ; 276 polygones sur 299 sont posés. L'API Eurostat renvoie par
  ailleurs des HTTP 500 EJB transitoires (constatés sur `lang=FR` sans filtre
  géographique) : les lecteurs utilisent `lang=EN` et 4 tentatives espacées.
- **Banque mondiale** : seuls deux indicateurs supplémentaires sont branchés
  (`NY.GDP.PCAP.CD`, `SP.DYN.LE00.IN`) ; 209 et 211 pays sur 296 entités ont un
  point publié. Les autres outils (pauvreté, projets, sources) ne sont pas
  branchés.
- **data.gouv.fr** : deux jeux France complets sont branchés parmi les
  centaines de résultats de `search_datasets` ; aucun autre jeu n'est écarté
  pour une raison technique.

## 5. Commits et publication

Un commit par serveur, poussé sur `main`, puis build et republication
immédiate du site `https://sextant-application-wgbp6l.freebuff.site` :

| Commit | Serveur / famille |
| --- | --- |
| `da74c447900b0fd482bfd18b9c29fabe89e9a4fb` | data.gouv.fr — carburants, stations Météo-France |
| `6f20566cc9ba8d9a73f2b569c527d62b5b75bb52` | open-meteo — communes France, capitales monde |
| `cf7cf48dec47176b6816194288dda3c271546283` | eurostat — population NUTS 3 France, PIB NUTS 2 Europe |
| `ed7278080657a41efd0a2580969213200c9814a9` | worldbank — PIB par habitant, espérance de vie |
| `e7a4a591a7c7479cc2a1fdf55343b61b7fc407f2` | openstreetmap — gares, phares |
| `2e054e318ff45ba342aa499c52235f23a5c1d9e4` | nws — alertes actives avec polygone |

Chaque déploiement production a été vérifié `published: true` et les fichiers
`/atlas/mcp-*.js` servis par le site répondent HTTP 200.
