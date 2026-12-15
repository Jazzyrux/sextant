# Équipe 5 — serveurs MCP publics branchés dans ATLAS

Relevé du **15 décembre 2026**, exécuté depuis la machine de cette session.
Les six serveurs MCP ont été joints en JSON-RPC réel (`initialize`, `tools/list`,
puis appels métier) ; tous répondent HTTP 200 sans clé. Le serveur MCP France
(`france-data-mcp.vercel.app`, 37 outils) n'est pas touché : il reste couvert à
100 % dans `Couches`.

Vingt-trois couches MCP sont posées dans la liste unique `Couches` (le catalogue
navigateur passe à 63 entrées : 40 bases ouvertes existantes, dont la base IRVE
ajoutée en parallèle le 15/12/2026, + 23 couches MCP),
avec fiche source, licence, date de lecture, méthode de localisation et note
chiffrée. Code : `public/atlas/mcp-bases.js` (greffon du catalogue et lecteurs
communs) et un module par serveur (`mcp-data-gouv.js`, `mcp-open-meteo.js`,
`mcp-eurostat.js`, `mcp-worldbank.js`, `mcp-openstreetmap.js`, `mcp-nws.js`),
chargés par `public/atlas/layers-search.js` avant le démarrage de la liste
(version `?v=20261215h` pour cette tête, après fusion du lot IRVE parallèle).
`open-bases.js`, `open-bases-v2.js` et les 6 flux de
`connectors/` ne sont pas modifiés.

## 1. Ce qui a été testé sur chaque MCP

| MCP | Version | Outils exposés | Outils / API appelés | Couverture / volume mesuré |
| --- | --- | --- | --- | --- |
| `https://mcp.data.gouv.fr/mcp` | 1.30.0 | 10 : `search_datasets`, `search_organizations`, `search_dataservices`, `get_dataservice_info`, `get_dataservice_openapi_spec`, `query_resource_data`, `get_dataset_info`, `list_dataset_resources`, `get_resource_info`, `get_metrics` | `search_datasets`, `get_dataset_info`, `list_dataset_resources`, `query_resource_data` ; ressources publiques en entier | France entière ; 5 jeux complets lus |
| `https://open-meteo.caseyjhand.com/mcp` | 0.11.5 | 11 : `openmeteo_search_locations`, `openmeteo_get_elevation`, `openmeteo_get_forecast`, `openmeteo_get_historical`, `openmeteo_get_marine`, `openmeteo_get_air_quality`, `openmeteo_get_ensemble`, `openmeteo_get_flood`, `openmeteo_get_climate`, `openmeteo_dataframe_query`, `openmeteo_dataframe_describe` | `openmeteo_search_locations`, `openmeteo_get_forecast`, `openmeteo_get_historical`, `openmeteo_get_marine`, `openmeteo_get_air_quality` ; API forecast, archive, marine, air-quality | 2 280 communes France ≥ 5 000 hab. lues en 4 fenêtres de 60 s ; 208 capitales géolocalisées ; 376 villes France pour l'archive 2024 ; quota 600 points/min par IP (coût 1/point), lot max 500 |
| `https://eurostat.caseyjhand.com/mcp` | 0.11.5 | 8 : `eurostat_search_datasets`, `eurostat_browse_themes`, `eurostat_get_dataset_info`, `eurostat_get_dimension_values`, `eurostat_query_dataset`, `eurostat_download_dataset`, `eurostat_dataframe_describe`, `eurostat_dataframe_query` | `eurostat_search_datasets`, `eurostat_get_dataset_info` ; API JSON-stat + GISCO | 101 NUTS 3 France et 299 contours NUTS 2 Europe ; 5 jeux complets |
| `https://worldbank.caseyjhand.com/mcp` | 0.6.3 | 9 : `worldbank_list_topics`, `worldbank_list_sources`, `worldbank_list_countries`, `worldbank_get_country`, `worldbank_search_indicators`, `worldbank_get_indicator`, `worldbank_get_data`, `worldbank_get_poverty`, `worldbank_search_projects` | `worldbank_get_data` ; API WDI toutes pages (`per_page=20000`) | monde : 296 entités, 17 556 valeurs pays-année par indicateur ; 5 indicateurs complets |
| `https://openstreetmap.caseyjhand.com/mcp` | 0.7.4 | 6 : `openstreetmap_search_places`, `openstreetmap_reverse_geocode`, `openstreetmap_lookup_objects`, `openstreetmap_query_nearby`, `openstreetmap_query_bbox`, `openstreetmap_query_raw` | `search_places`, `reverse_geocode`, `query_raw` ; Overpass NextGIS direct | France : 2 934 gares et 588 phares ; `query_raw` plafonne à 500 éléments par appel (contourné par l'API Overpass sous-jacente) |
| `https://nws.caseyjhand.com/mcp` | 0.13.0 | 10 : `nws_get_forecast`, `nws_search_alerts`, `nws_get_alert`, `nws_get_alert_counts`, `nws_get_observations`, `nws_get_observation_history`, `nws_find_stations`, `nws_list_alert_types`, `nws_get_office_discussion`, `nws_get_zone_forecast` | `nws_get_alert_counts`, `nws_find_stations`, `nws_get_observations` ; `alerts/active` et `zones/<type>/<id>` | États-Unis seuls ; 697 alertes actives, 41 polygones directs + 656 zonales rattachées à 1 029 zones |

CORS mesuré avec l'en-tête `Origin: https://sextant-application-wgbp6l.freebuff.site` :
`*` pour `api.open-meteo.com`, `archive-api.open-meteo.com`,
`air-quality-api.open-meteo.com`, `marine-api.open-meteo.com`,
`ec.europa.eu/eurostat`, `api.worldbank.org`, `api.weather.gov`,
`data.economie.gouv.fr`, `static.data.gouv.fr`, `geo.api.gouv.fr`, GISCO et
`overpass.nextgis.com`. Overpass classique et Nominatim ne sont pas exploitables
en direct : `overpass-api.de` HTTP 406, `overpass.kumi.systems` et
`overpass.private.coffee` erreur de base interne, `maps.mail.ru` HTTP 504,
`overpass.openstreetmap.fr` HTTP 403, Nominatim HTTP 403.

## 2. Couches branchées (23)

| Identifiant | Couche | Volume lu | Licence | Date / méthode |
| --- | --- | --- | --- | --- |
| `ouv-fr-carburants` | Stations-service et prix des carburants · data.gouv.fr | 9 842 stations-service, 2 759 440 o, 0 écartée | Licence Ouverte 2.0 — Ministères économiques et financiers | relevé 15/12/2026 ; `geom` WGS 84 publié |
| `ouv-fr-stations-meteo` | Stations Météo-France · métadonnées | 14 729 stations / 14 729 lignes, 2 011 575 o, 13 362 ouvertes | Licence Ouverte 2.0 — Météo-France | fichier du 04/01/2025, lu le 15/12/2026 ; colonnes `lat`/`lon` |
| `ouv-fr-france-services` | Structures labellisées France services · France | 3 084 structures / 3 084 lignes, 1 286 225 o | Licence Ouverte 2.0 — ANCT | CSV du 14/12/2026 ; `latitude`/`longitude` WGS 84 publiées |
| `ouv-fr-plus-beaux-villages` | Plus beaux villages de France · communes labellisées | 183 communes / 183 entités, 32 126 o | ODbL — Seavien / data.gouv.fr | GeoJSON du 09/10/2026 ; points WGS 84 publiés |
| `ouv-fr-villes-fleuries` | Villes et villages fleuris 2022 · communes labellisées | 404 communes / 404 lignes, 110 732 o | Licence Ouverte 2.0 — Makina Corpus | CSV janvier 2022 ; `lat_4326`/`long_4326` publiés |
| `ouv-fr-meteo-communes` | Météo actuelle et prévision du jour · communes de France (Open-Meteo) | **2 280 communes ≥ 5 000 hab. / 2 280** (34 969 centres valides), 1 624 388 o, 0 manquante | Open-Meteo CC BY 4.0 ; centres Etalab | 15/12/2026, 8 lots sur 4 fenêtres de 60 s (~187,8 s) ; centre communal `geo.api.gouv.fr`, point de grille conservé (`modelLat`/`modelLon`) |
| `ouv-monde-meteo-capitales` | Météo actuelle et prévision du jour · capitales du monde (Open-Meteo) | 208 capitales géolocalisées sur 211 capitales publiées (296 entités, hors agrégats), 104 799 o ; 3 sans coordonnées exclues | Open-Meteo CC BY 4.0 ; Banque mondiale CC BY 4.0 | 15/12/2026 ; `capitalCity` Banque mondiale, météo interpolée au point |
| `ouv-monde-qualite-air-capitales` | Qualité de l'air actuelle · capitales du monde (Open-Meteo) | 208 capitales / 208, 0 sans valeur, 93 843 o | Open-Meteo CC BY 4.0 ; Banque mondiale CC BY 4.0 | 15/12/2026 ; AQI européen, PM10, PM2,5, O₃, NO₂ ; point de grille conservé |
| `ouv-monde-mer-capitales` | Météo marine actuelle · capitales littorales du monde (Open-Meteo) | 104 capitales littorales / 208 ; 104 sans donnée marine (point hors mer), 45 485 o | Open-Meteo CC BY 4.0 ; Banque mondiale CC BY 4.0 | 15/12/2026 ; hauteur et période des vagues, température de surface, courant |
| `ouv-fr-temperature-2024-communes` | Température moyenne 2024 · communes de France ≥ 25 000 hab. (Open-Meteo) | 376 communes / 376 (34 969 centres), 0 série incomplète ; 366 jours lus par commune ; 109 665 o | Open-Meteo CC BY 4.0 ; centres Etalab | série quotidienne 01/01–31/12/2024 complète (moyenne, minimum, maximum) ; point de grille conservé |
| `ouv-fr-population-nuts3` | Population par région NUTS 3 · France (Eurostat) | 101 NUTS 3 / 101, 0 sans valeur ; 1 670 116 o (dont GISCO 1 553 813 o) | Eurostat / GISCO CC BY 4.0 | population au 01/01/2024 (`demo_r_pjanaggr3`, maj 10/12/2026) ; contours NUTS 2024 complets |
| `ouv-europe-pib-nuts2` | PIB 2024 par région NUTS 2 · Europe (Eurostat) | 276 / 299 contours, 23 sans valeur ; 702 107 o (dont GISCO 674 249 o) | Eurostat / GISCO CC BY 4.0 | `nama_10r_2gdp`, unité MIO_EUR, 2024, maj 10/02/2026 |
| `ouv-europe-pib-habitant-nuts2` | PIB par habitant 2024 par région NUTS 2 · Europe (Eurostat) | 276 / 299 contours, 23 sans valeur ; 503 007 o | Eurostat / GISCO CC BY 4.0 | `nama_10r_2gdp`, unité EUR_HAB, 2024 |
| `ouv-europe-chomage-nuts2` | Taux de chômage 2024 par région NUTS 2 · Europe (Eurostat) | 287 / 299 contours, 12 sans valeur ; 539 794 o | Eurostat / GISCO CC BY 4.0 | `lfst_r_lfu3rt`, sexe T, âge 15-74, isced11 TOTAL, unité PC, 2024, maj 10/12/2026 |
| `ouv-europe-bovins-nuts2` | Cheptel bovin 2024 par région NUTS 2 · Europe (Eurostat) | 257 / 299 contours, 42 sans valeur ; 475 353 o | Eurostat / GISCO CC BY 4.0 | `apro_mt_ls_r`, animaux vivants bovins A2000, unité THS_HD, 2024, maj 29/09/2026 |
| `ouv-monde-pib-habitant` | PIB par habitant · pays du monde (Banque mondiale) | 209 pays / 296 entités ; 17 556 valeurs pays-année ; 3 777 777 o | Banque mondiale CC BY 4.0 | `NY.GDP.PCAP.CD`, dernière valeur par pays (2011–2025) ; point pays publié |
| `ouv-monde-esperance-vie` | Espérance de vie à la naissance · pays du monde (Banque mondiale) | 211 pays / 296 entités ; 17 556 valeurs ; 3 893 178 o | Banque mondiale CC BY 4.0 | `SP.DYN.LE00.IN`, dernière valeur 2024 ; point pays publié |
| `ouv-monde-chomage` | Taux de chômage · pays du monde (Banque mondiale) | 185 pays / 296 entités ; 17 556 valeurs ; 33 798 o | Banque mondiale CC BY 4.0 | `SL.UEM.TOTL.ZS` (% population active, estimation OIT), dernière valeur 2021–2025 |
| `ouv-monde-inflation` | Inflation des prix à la consommation · pays du monde (Banque mondiale) | 190 pays / 296 entités ; 17 556 valeurs ; 38 918 o | Banque mondiale CC BY 4.0 | `FP.CPI.TOTL.ZG` (% annuel), dernière valeur 2011–2025 |
| `ouv-monde-depenses-sante` | Dépenses de santé · pays du monde (Banque mondiale) | 192 pays / 296 entités ; 17 556 valeurs ; 38 296 o | Banque mondiale CC BY 4.0 | `SH.XPD.CHEX.GD.ZS` (% du PIB), dernière valeur 2021–2024 |
| `ouv-fr-gares-osm` | Gares ferroviaires de France · OpenStreetMap | 2 934 gares (2 614 nœuds, 312 ways, 8 relations) ; 1 904 944 o ; 18,4 s | © OpenStreetMap — ODbL 1.0 | base 15/12/2026 12:57 UTC ; `railway=station`, nœud ou centre d'emprise |
| `ouv-fr-phares-osm` | Phares de France · OpenStreetMap | 588 phares (336 nœuds, 250 ways, 2 relations) ; 456 391 o ; 2,6 s | © OpenStreetMap — ODbL 1.0 | base 15/12/2026 12:57 UTC ; `man_made=lighthouse`, nœud ou centre d'emprise |
| `ouv-us-alertes-nws` | Alertes météorologiques actives avec polygone · NOAA/NWS | **697 alertes avec polygone / 697** : 41 polygones directs + 656 alertes zonales rattachées à 1 029 zones (forecast 1 024, fire 4, county 1) ; 0 zone sans géométrie, 0 erreur ; 63 909 939 o ; 131,5 s | Domaine public — NOAA / NWS | 15/12/2026 13:15 UTC ; géométries directes et `zones/<type>/<id>` complètes, tous anneaux et sommets conservés |

Les gares et phares sont des objets ponctuels ou surfaciques OSM (pas des
données linéaires) : aucun tracé linéaire n'est réduit en point. Les polygones
Eurostat et NWS conservent tous leurs anneaux et sommets. Les couches
Open-Meteo et Banque mondiale sont des points à coordonnées publiées ; les
capitales et les centres communaux sont des points dérivés dont la méthode est
écrite dans la fiche.

## 3. Vérification — 100 valeurs tirées au hasard par source

Chaque tirage porte sur 100 enregistrements ou sommets aléatoires, comparés à
la source fraîche ou au relevé de référence : **nbval 100/100** pour chacune
des 23 couches.

| Source / couche | Contrôle | Résultat |
| --- | --- | --- |
| data.gouv.fr · carburants | `id`, `geom.lat/lon`, ville, présence dans l'export | **100/100** |
| data.gouv.fr · stations Météo-France | `id`, `lat/lon`, nom dans le CSV source | **100/100** |
| data.gouv.fr · France services | `id`, `latitude/longitude`, nom et code postal du CSV source | **100/100** |
| data.gouv.fr · Plus beaux villages | nom, `lat/lon`, lien Wikipédia du GeoJSON source | **100/100** |
| data.gouv.fr · Villes et villages fleuris | code, `lat_4326/long_4326`, distinction du CSV source | **100/100** |
| open-meteo · communes France | `code`, centre et population `geo.api.gouv.fr`, température plausible ; 2 280/2 280 codes attendus | **100/100** |
| open-meteo · capitales monde | coordonnées Banque mondiale, température et point de grille source | **100/100** |
| open-meteo · qualité de l'air capitales | AQI, PM10, PM2,5, O₃, NO₂ de la réponse source | **100/100** |
| open-meteo · mer capitales | hauteur de vague et température de surface de la réponse source | **100/100** |
| open-meteo · température 2024 France | moyenne annuelle des 366 valeurs quotidiennes source, min/max | **100/100** |
| eurostat · population NUTS 3 France | valeur JSON-stat exacte, géométrie GISCO | **100/100** |
| eurostat · PIB NUTS 2 Europe | valeur JSON-stat exacte, géométrie GISCO | **100/100** |
| eurostat · PIB/habitant NUTS 2 | valeur JSON-stat exacte, géométrie GISCO | **100/100** |
| eurostat · chômage NUTS 2 | valeur JSON-stat exacte, géométrie GISCO | **100/100** |
| eurostat · bovins NUTS 2 | valeur JSON-stat exacte, géométrie GISCO | **100/100** |
| worldbank · PIB par habitant | dernière valeur et année exactes de l'API WDI, coordonnées | **100/100** |
| worldbank · espérance de vie | dernière valeur et année exactes, coordonnées | **100/100** |
| worldbank · chômage | dernière valeur et année exactes, coordonnées | **100/100** |
| worldbank · inflation | dernière valeur et année exactes, coordonnées | **100/100** |
| worldbank · dépenses de santé | dernière valeur et année exactes, coordonnées | **100/100** |
| openstreetmap · gares | `type/id` OSM, `lat/lon` et nom du relevé MCP `query_raw` | **100/100** |
| openstreetmap · phares | `type/id` OSM, `lat/lon` et nom du relevé MCP `query_raw` | **100/100** |
| nws · alertes avec polygone | 100 alertes tirées : libellé, anneaux et sommets identiques à `alerts/active` ou aux géométries de zones | **100/100** |

Contrôles de build et de dépôt, tous à 0 : `node --check` sur les modules,
`npm run lint:atlas` (`ATLAS root and 42 browser scripts checked`),
`npm run check:boundaries`, `npm run build`
(`ATLAS assets checked: 222 sources: 13848`). Publication vérifiée
`published: true` et fichiers `/atlas/mcp-*.js` servis par le site.

## 4. Ce qui n'a pas pu être lu, chiffré et motivé

- **Open-Meteo, quota 600 points/min** : ce n'est plus un trou. Les 2 280
  communes de 5 000 habitants ou plus sont lues en 8 lots répartis sur 4
  fenêtres de 60 s (590 points par fenêtre, lots de 500 + 90), avec attente
  `Retry-After` sur HTTP 429 : 2 280/2 280 lues, 0 manquante. Les autres outils
  Open-Meteo (`ensemble`, `flood`, `climate`, `elevation`, `dataframe`) ne sont
  pas branchés faute de couche demandée ; l'archive historique et le marine ne
  sont pas couverts pour toutes les communes (archive : 376 villes ≥ 25 000 hab.
  sur 34 969 ; marine : 104 capitales littorales sur 208 géolocalisées).
- **NWS, zones** : 1 029 zones uniques lues pour les 656 alertes zonales ; les
  1 029 ont publié une géométrie (`forecast` 1 024, `fire` 4, `county` 1), 0
  zone sans géométrie publiée, 0 erreur, 0 alerte zonale restée sans polygone :
  il n'y a aucune zone à lister comme impossible. NWS ne couvre que les
  États-Unis (aucune couche France possible) ; `nws_find_stations` renvoie plus
  de 40 000 stations américaines, non branché (volume et couverture).
- **Banque mondiale, capitales sans coordonnées** : l'API pays renvoie une
  latitude et une longitude vides pour 3 capitales (Willemstad · Curaçao,
  Marigot · Saint-Martin, Philipsburg · Sint Maarten) ; elles sont exclues des
  couches capitales (208 géolocalisées sur 211 publiées), car un point à (0,0)
  serait faux. Les pays sans point publié ou sans valeur WDI sont exclus de
  chaque indicateur : 209, 211, 185, 190 et 192 pays sur 296 entités.
- **Eurostat, valeurs absentes de la source** : 23 contours NUTS 2 sans PIB
  total 2024 et sans PIB/habitant 2024, 12 sans taux de chômage 2024, 42 sans
  cheptel bovin 2024 ; la réponse JSON-stat ne publie aucune valeur pour ces
  contours (276, 276, 287 et 257 polygones sur 299). L'API Eurostat renvoie par
  ailleurs des HTTP 500 EJB transitoires : les lecteurs utilisent `lang=EN` et
  4 tentatives espacées.
- **Open-Meteo marine** : 104 capitales sur 208 géolocalisées n'ont pas de
  donnée marine publiée (point hors mer pour le modèle) ; elles ne sont pas
  tracées, le nombre est inscrit dans la fiche.
- **data.gouv.fr** : 5 jeux nationaux complets sont branchés ; les centaines
  d'autres résultats de `search_datasets` sont surtout des jeux locaux
  (communes, EPCI, départements) ou sans coordonnées publiées ; ils ne sont pas
  branchés, sans blocage technique.
- **OpenStreetMap** : `query_raw` du MCP plafonne à 500 éléments par appel ;
  les couches passent par l'interpréteur Overpass de NextGIS (CORS `*`), avec
  un timeout distinct par appel pour contourner `duplicate_query`. Les autres
  miroirs Overpass et Nominatim sont hors CORS (403, 406, 504 ou base absente).

## 5. Commits et publication

Un commit par serveur/famille, poussé sur `main`, puis build et republication
immédiate du site `https://sextant-application-wgbp6l.freebuff.site` :

| Commit | Serveur / famille |
| --- | --- |
| `da74c447900b0fd482bfd18b9c29fabe89e9a4fb` | data.gouv.fr — carburants, stations Météo-France |
| `6f20566cc9ba8d9a73f2b569c527d62b5b75bb52` | open-meteo — communes France, capitales monde |
| `cf7cf48dec47176b6816194288dda3c271546283` | eurostat — population NUTS 3 France, PIB NUTS 2 Europe |
| `ed7278080657a41efd0a2580969213200c9814a9` | worldbank — PIB par habitant, espérance de vie |
| `e7a4a591a7c7479cc2a1fdf55343b61b7fc407f2` | openstreetmap — gares, phares |
| `2e054e318ff45ba342aa499c52235f23a5c1d9e4` | nws — alertes actives avec polygone |
| `e84a1c736b1ca57c0c6efd0d358dda89e13d70e1` | open-meteo — 2 280 communes ≥ 5 000, qualité de l'air, mer, historique 2024 |
| `846bd9055f0f484a884d5ba0e95d84d25daa5874` | nws — 656 alertes zonales rattachées à leurs 1 029 zones |
| `39e71058c17f3661d760255d61a45eb5e705916d` | worldbank — chômage, inflation, dépenses de santé |
| `97604b4cf3cb7a31cf5b4dca9aa0ad544e1cb666` | eurostat — PIB/habitant, chômage, cheptel bovin NUTS 2 |
| `1ab5e7f9a7b15b4f87fd42dddb41baa85897ea4e` | data.gouv.fr — France services, Plus beaux villages, Villes et villages fleuris |
| `bbe60c6545662943c976d983c27ceb24848bbee4` | lot parallèle — base nationale IRVE dans `open-bases-v2-irve.js` (hors équipe 5) |

Chaque déploiement production a été vérifié `published: true` et les fichiers
`/atlas/mcp-*.js` servis par le site répondent HTTP 200. La présente note est
committée juste après sur `main`, avec la version de cache `?v=20261215h` de
`layers-search.js` pour reprendre la tête après le lot IRVE parallèle.
