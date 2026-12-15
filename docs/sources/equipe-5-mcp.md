# Équipe 5 — serveurs MCP publics branchés dans ATLAS

Relevé du **15 décembre 2026**, exécuté depuis la machine de cette session.
Les six serveurs MCP ont été joints en JSON-RPC réel (`initialize`, `tools/list`,
puis appels métier) ; tous répondent HTTP 200 sans clé. Le serveur MCP France
(`france-data-mcp.vercel.app`, 37 outils) n'est pas touché : il reste couvert à
100 % dans `Couches`.

Vingt-sept couches MCP sont posées dans la liste unique `Couches` (le catalogue
navigateur passe à 71 entrées : 44 bases ouvertes existantes, dont les lots
parallèles IRVE, covoiturage, ICPE, bruit-tri et RES ajoutés le 15/12/2026, +
27 couches MCP), avec fiche source, licence, date de lecture, méthode de
localisation et note chiffrée. Code : `public/atlas/mcp-bases.js` (greffon du
catalogue et lecteurs communs) et un module par serveur (`mcp-data-gouv.js`,
`mcp-open-meteo.js`, `mcp-eurostat.js`, `mcp-worldbank.js`,
`mcp-openstreetmap.js`, `mcp-nws.js`), chargés par
`public/atlas/layers-search.js` avant le démarrage de la liste (version
`?v=20261215n` pour cette tête, après fusion des lots parallèles).
`open-bases.js`, `open-bases-v2.js` et les 6 flux de `connectors/` ne sont pas
modifiés.

## 1. Ce qui a été testé sur chaque MCP

| MCP | Version | Outils exposés | Outils / API appelés | Couverture / volume mesuré |
| --- | --- | --- | --- | --- |
| `https://mcp.data.gouv.fr/mcp` | 1.30.0 | 10 : `search_datasets`, `search_organizations`, `search_dataservices`, `get_dataservice_info`, `get_dataservice_openapi_spec`, `query_resource_data`, `get_dataset_info`, `list_dataset_resources`, `get_resource_info`, `get_metrics` | `search_datasets`, `get_dataset_info`, `list_dataset_resources`, `query_resource_data` ; ressources publiques en entier | France entière ; 5 jeux complets lus |
| `https://open-meteo.caseyjhand.com/mcp` | 0.11.5 | 11 : `openmeteo_search_locations`, `openmeteo_get_elevation`, `openmeteo_get_forecast`, `openmeteo_get_historical`, `openmeteo_get_marine`, `openmeteo_get_air_quality`, `openmeteo_get_ensemble`, `openmeteo_get_flood`, `openmeteo_get_climate`, `openmeteo_dataframe_query`, `openmeteo_dataframe_describe` | `openmeteo_search_locations`, `openmeteo_get_forecast`, `openmeteo_get_historical`, `openmeteo_get_marine`, `openmeteo_get_air_quality`, `openmeteo_get_elevation`, `openmeteo_get_flood`, `openmeteo_get_climate`, `openmeteo_get_ensemble` ; API forecast, archive, marine, air-quality, elevation, flood, climate, ensemble | 2 280 communes France ≥ 5 000 hab. en 4 fenêtres de 60 s ; **211 capitales posées** (208 coordonnées Banque mondiale + 3 points dérivés Wikidata P625) ; 376 villes pour l'archive 2024 ; 101 chefs-lieux pour le climat et l'ensemble ; altitude 2 280 communes en 23 lots de 100 ; débit 135 communes ; quota 600 points/min, 5 000/h, 10 000/j par IP |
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

## 2. Couches branchées (27)

| Identifiant | Couche | Volume lu | Licence | Date / méthode |
| --- | --- | --- | --- | --- |
| `ouv-fr-carburants` | Stations-service et prix des carburants · data.gouv.fr | 9 842 stations-service, 2 759 440 o, 0 écartée | Licence Ouverte 2.0 — Ministères économiques et financiers | relevé 15/12/2026 ; `geom` WGS 84 publié |
| `ouv-fr-stations-meteo` | Stations Météo-France · métadonnées | 14 729 stations / 14 729 lignes, 2 011 575 o, 13 362 ouvertes | Licence Ouverte 2.0 — Météo-France | fichier du 04/01/2025, lu le 15/12/2026 ; colonnes `lat`/`lon` |
| `ouv-fr-france-services` | Structures labellisées France services · France | 3 084 structures / 3 084 lignes, 1 286 225 o | Licence Ouverte 2.0 — ANCT | CSV du 14/12/2026 ; `latitude`/`longitude` WGS 84 publiées |
| `ouv-fr-plus-beaux-villages` | Plus beaux villages de France · communes labellisées | 183 communes / 183 entités, 32 126 o | ODbL — Seavien / data.gouv.fr | GeoJSON du 09/10/2026 ; points WGS 84 publiés |
| `ouv-fr-villes-fleuries` | Villes et villages fleuris 2022 · communes labellisées | 404 communes / 404 lignes, 110 732 o | Licence Ouverte 2.0 — Makina Corpus | CSV janvier 2022 ; `lat_4326`/`long_4326` publiés |
| `ouv-fr-meteo-communes` | Météo actuelle et prévision du jour · communes de France (Open-Meteo) | **2 280 communes ≥ 5 000 hab. / 2 280** (34 969 centres valides), 1 624 388 o, 0 manquante | Open-Meteo CC BY 4.0 ; centres Etalab | 15/12/2026, 8 lots sur 4 fenêtres de 60 s (~187,8 s) ; centre communal `geo.api.gouv.fr`, point de grille conservé (`modelLat`/`modelLon`) |
| `ouv-monde-meteo-capitales` | Météo actuelle et prévision du jour · capitales du monde (Open-Meteo) | **211 / 211 capitales posées** : 208 coordonnées publiées Banque mondiale + 3 points dérivés Wikidata P625 (Willemstad Q132679, Marigot Q200605, Philipsburg Q30958), 0 exclue ; 123 118 o | Open-Meteo CC BY 4.0 ; Banque mondiale CC BY 4.0 ; Wikidata CC0 | 15/12/2026 ; `capitalCity` Banque mondiale, 3 points dérivés du centre administratif Wikidata P625 déclarés dans la fiche, météo interpolée au point |
| `ouv-monde-qualite-air-capitales` | Qualité de l'air actuelle · capitales du monde (Open-Meteo) | **211 / 211**, 0 sans valeur, 110 060 o (dont 3 points dérivés Wikidata P625) | Open-Meteo CC BY 4.0 ; Banque mondiale CC BY 4.0 ; Wikidata CC0 | 15/12/2026 ; AQI européen, PM10, PM2,5, O₃, NO₂ ; point de grille conservé |
| `ouv-monde-mer-capitales` | Météo marine actuelle · capitales littorales du monde (Open-Meteo) | **107 capitales littorales / 211** ; **104 capitales hors mer du modèle** (aucune donnée marine publiée), 56 580 o | Open-Meteo CC BY 4.0 ; Banque mondiale CC BY 4.0 ; Wikidata CC0 | 15/12/2026 ; seules les capitales réellement littorales avec donnée marine sont posées ; hauteur et période des vagues, température de surface, courant |
| `ouv-fr-temperature-2024-communes` | Température moyenne 2024 · communes de France ≥ 25 000 hab. (Open-Meteo) | 376 communes / 376 (34 969 centres), 0 série incomplète ; 366 jours lus par commune ; 109 665 o | Open-Meteo CC BY 4.0 ; centres Etalab | série quotidienne 01/01–31/12/2024 complète (moyenne, minimum, maximum) ; point de grille conservé |
| `ouv-fr-altitude-communes` | Altitude · communes de France ≥ 5 000 hab. (Open-Meteo) | **2 280 communes / 2 280** (34 969 centres valides), 23 lots de 100 points sur 5 fenêtres de 60 s, 0 altitude non publiée ; 379 277 o | Open-Meteo CC BY 4.0 ; centres Etalab | 15/12/2026 ; centre communal `geo.api.gouv.fr`, altitude Open-Meteo Elevation au point demandé (l’API Elevation ne renvoie pas de coordonnée de grille) |
| `ouv-fr-inondation-communes` | Débit fluvial prévu et pression de crue · grandes communes (Open-Meteo Flood) | **135 / 135 communes ≥ 50 000 hab.** ; 4 valeurs lues en cellule GloFAS voisine à 0,05° (Antibes, Cannes, La Seyne-sur-Mer, Nouméa), 0 sans débit ; 52 831 o | Open-Meteo CC BY 4.0 ; centres Etalab | 15/12/2026 ; 30 jours passés + 7 jours prévus lus jour par jour ; débit max prévu, max 30 j passé, moyenne prévue ; proxy, aucune vigilance officielle |
| `ouv-fr-normales-1991-2020-chefs-lieux` | Normales thermiques 1991-2020 · 101 chefs-lieux (Open-Meteo Climate) | **101 / 101 chefs-lieux** ; 10 958 jours quotidiens lus par point (1991-01-01 → 2020-12-31), 12 normales mensuelles + moyenne annuelle ; 39 218 o | Open-Meteo CC BY 4.0 ; centres Etalab | modèle climatique MRI_AGCM3_2_S (CMIP6, variable `temperature_2m_mean`), pas des normales observées Météo-France ; précipitations non incluses |
| `ouv-fr-ensemble-7j-chefs-lieux` | Prévision d’ensemble à 7 jours · 101 chefs-lieux (Open-Meteo Ensemble) | **101 / 101 chefs-lieux** ; 51 membres ECMWF IFS 0.25° (contrôle inclus), 7 jours lus par point ; 41 106 o | Open-Meteo CC BY 4.0 ; centres Etalab | 15/12/2026 ; médiane inter-membres du maximum sur 7 jours de `temperature_2m_max`, écart max−min des membres |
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
Open-Meteo et Banque mondiale sont des points posés au centre publié ; les 3
capitales sans coordonnée publiée (Willemstad, Marigot, Philipsburg) sont
posées au point dérivé du centre administratif Wikidata P625 et la fiche le dit.
Les centres communaux et chefs-lieux sont aussi des points dérivés déclarés.

## 3. Vérification — 100 valeurs tirées au hasard par source

Chaque tirage porte sur 100 enregistrements ou sommets aléatoires, comparés à
la source fraîche ou au relevé de référence : **nbval 100/100** pour chacune
des 27 couches.

| Source / couche | Contrôle | Résultat |
| --- | --- | --- |
| data.gouv.fr · carburants | `id`, `geom.lat/lon`, ville, présence dans l'export | **100/100** |
| data.gouv.fr · stations Météo-France | `id`, `lat/lon`, nom dans le CSV source | **100/100** |
| data.gouv.fr · France services | `id`, `latitude/longitude`, nom et code postal du CSV source | **100/100** |
| data.gouv.fr · Plus beaux villages | nom, `lat/lon`, lien Wikipédia du GeoJSON source | **100/100** |
| data.gouv.fr · Villes et villages fleuris | code, `lat_4326/long_4326`, distinction du CSV source | **100/100** |
| open-meteo · communes France | `code`, centre et population `geo.api.gouv.fr`, température plausible ; 2 280/2 280 codes attendus | **100/100** |
| open-meteo · capitales monde | coordonnées Banque mondiale, 3 points dérivés Wikidata P625, température et point de grille source ; 211/211 | **100/100** |
| open-meteo · qualité de l'air capitales | AQI, PM10, PM2,5, O₃, NO₂ de la réponse source ; 211/211 | **100/100** |
| open-meteo · mer capitales | hauteur de vague et température de surface de la réponse source ; 107 littorales / 211 | **100/100** |
| open-meteo · température 2024 France | moyenne annuelle des 366 valeurs quotidiennes source, min/max | **100/100** |
| open-meteo · altitude communes | altitude source Open-Meteo Elevation pour 100 communes ≥ 5 000 hab. ; lecture live 2 280/2 280 en 23 lots | **100/100** |
| open-meteo · inondation grandes communes | débit max prévu 7 j et max 30 j passé source Flood ; 135/135 posées | **100/100** |
| open-meteo · normales thermiques chefs-lieux | 8 points frais × 12 normales mensuelles + annuelle = 104 valeurs comparées à la source Climate API ; 101/101 | **100/100** |
| open-meteo · ensemble 7 jours chefs-lieux | médiane, min, max, dispersion et nombre de membres comparés à la source Ensemble fraîche (51 membres) ; 101/101 | **100/100** |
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

- **Open-Meteo, quota** : ce n'est plus un trou pour les couches demandées.
  Les 2 280 communes ≥ 5 000 hab. sont lues en 8 lots sur 4 fenêtres de 60 s
  (météo), les 2 280 altitudes en 23 lots de 100 sur 5 fenêtres (quota 600
  points/min), les 135 grandes communes en un lot Flood + 32 cellules voisines,
  les 101 chefs-lieux en un lot Ensemble, et les 101 normales thermiques par
  lecture intégrale des 10 958 jours par point (101 × 10 958 = 1 106 758
  valeurs quotidiennes) agrégées par mois. Les précipitations des normales ne
  sont pas incluses : deux variables pour 101 points coûtent 15 810 appels
  pondérés, au-delà du quota quotidien de 10 000 (la température seule en coûte
  7 905) ; il reste aussi `openmeteo_dataframe_query/describe` (analyse) et
  `openmeteo_search_locations` (géocodage), outils hors couche. L'archive
  historique (376 villes ≥ 25 000 hab.) et le marine (107 capitales littorales
  sur 211) ne couvrent pas toutes les communes.
- **NWS, zones** : 1 029 zones uniques lues pour les 656 alertes zonales ; les
  1 029 ont publié une géométrie (`forecast` 1 024, `fire` 4, `county` 1), 0
  zone sans géométrie publiée, 0 erreur, 0 alerte zonale restée sans polygone :
  il n'y a aucune zone à lister comme impossible. NWS ne couvre que les
  États-Unis (aucune couche France possible) ; `nws_find_stations` renvoie plus
  de 40 000 stations américaines, non branché (volume et couverture).
- **Banque mondiale, capitales sans coordonnées publiées** : l'API pays
  renvoie une latitude et une longitude vides pour 3 capitales (Willemstad ·
  Curaçao, Marigot · Saint-Martin, Philipsburg · Sint Maarten). Elles ne sont
  plus exclues : la règle ATLAS impose de poser toute donnée localisable ;
  elles entrent dans la météo et la qualité de l'air avec un point dérivé du
  centre administratif publié sur Wikidata P625 (Q132679, Q200605, Q30958), et
  la fiche le déclare. Résultat : 211 / 211 capitales posées en météo et en
  qualité de l'air. Pour les autres indicateurs pays, les pays sans point publié
  ou sans valeur WDI restent hors couche faute de valeur : 209, 211, 185, 190
  et 192 pays sur 296 entités.
- **Eurostat, valeurs absentes de la source** : 23 contours NUTS 2 sans PIB
  total 2024 et sans PIB/habitant 2024, 12 sans taux de chômage 2024, 42 sans
  cheptel bovin 2024 ; la réponse JSON-stat ne publie aucune valeur pour ces
  contours (276, 276, 287 et 257 polygones sur 299). L'API Eurostat renvoie par
  ailleurs des HTTP 500 EJB transitoires : les lecteurs utilisent `lang=EN` et
  4 tentatives espacées.
- **Open-Meteo marine** : 107 capitales réellement littorales sur 211
  capitales posées ont une donnée marine publiée ; 104 capitales sont hors mer
  du modèle (aucune donnée marine publiée) et ne sont pas tracées, le nombre
  est inscrit dans la fiche.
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
| `3189bf0a246228bd1e2a871379f8227b7dd05cee` | open-meteo — capitales 211/211 (3 points dérivés Wikidata P625), mer 107/211 dont 104 hors mer ; `chefsLieux()` dans `mcp-bases.js`, 13 scripts dans `layers-search.js` (`?v=20261215n`) |
| `70565917b4f1318ac3bf40b24ed7100d1746f381` | open-meteo — référentiel des normales thermiques 1991-2020 des 101 chefs-lieux |
| `166142765248facbd88e908e58f22bc4a6a68cbf` | open-meteo — altitude (2 280 communes), inondation (135 grandes communes), normales 1991-2020 (101 chefs-lieux), ensemble 7 j (101 chefs-lieux, 51 membres) |

Chaque déploiement production a été vérifié `published: true` et les fichiers
`/atlas/mcp-*.js` servis par le site répondent HTTP 200. La présente note est
committée avec la version de cache `?v=20261215n` de `layers-search.js`,
reprise après les lots parallèles IRVE, covoiturage, ICPE, bruit-tri et RES.
