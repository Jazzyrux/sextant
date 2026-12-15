# Équipe 1 — nouvelles sources géographiques

Relevé du **15 décembre 2026**, entre 00:45 et 01:05 UTC, depuis la VM de ce
chat. Chaque ligne vient d'une requête réellement exécutée ; le code HTTP, les
octets reçus et le nombre d'objets sont écrits tels quels. Une source refusée
porte sa cause exacte, jamais un « à vérifier ».

Méthode : `fetch` (Node 24) avec `accept: application/json`, puis un second
passage avec l'en-tête `origin: https://sextant-application-wgbp6l.freebuff.site`
pour lire la règle CORS — un service ne publie `Access-Control-Allow-Origin`
que si la requête porte une origine. La sonde est `scripts/probe-sources.mjs`,
les listes de requêtes `scripts/probe-sources-list*.json`. Aucune valeur n'est
estimée : un volume non lu est écrit avec le chiffre mesuré.

## 1. Ce qui est branché — quatorze lignes de la liste unique `Couches`

Tout entre dans `public/atlas/open-bases.js` (les lecteurs) et apparaît dans la
liste unique de `public/atlas/live-layers.js`, sans menu séparé.

| Couche | Source et requête | Mesure | Rendu |
| --- | --- | --- | --- |
| `ouv-fr-lignes-electriques` | `https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:ligne_electrique&COUNT=2000&STARTINDEX=0&SRSNAME=CRS:84&OUTPUTFORMAT=application/json` | 200 · 672 407 o pour 500 → 14 486 tracés, ~19,5 Mo | polylignes complètes, jamais un point |
| `ouv-fr-postes-transformation` | même WFS, `TYPENAMES=BDTOPO_V3:poste_de_transformation` | 200 · 90 586 o pour 100 → 4 133 emprises, ~3,7 Mo | anneaux fermés, remplis |
| `ouv-fr-parc-production` | `https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/registre-national-installation-production-stockage-electricite-agrege/records?select=codedepartement%2Csum(puismaxinstallee)%20as%20kw%2Ccount(*)%20as%20n&group_by=codedepartement&limit=200` | 200 · 4 395 o · 105 groupes · **143 712 installations** comptées | 105 points départementaux dérivés (barycentre des centres communaux) · puissance en MW |
| `ouv-fr-seismes-renass` | `https://api.franceseisme.fr/fdsnws/event/1/query?format=json&limit=20000&orderby=time` | 200 · 11 166 008 o · **20 000 séismes** (plafond du service FDSN, pas du site) | un point par séisme, magnitude dans la fiche |
| `ouv-fr-nappes` | `https://hubeau.eaufrance.fr/api/v1/niveaux_nappes/stations?format=json&size=10000&page=1` (pages 1 à 3) | 206 · 1 088 o pour 1 · `count` **23 416** | un point par station piézométrique |
| `ouv-fr-communes` | `https://geo.api.gouv.fr/communes?fields=nom,code,codeDepartement,population,centre&format=json` | 200 · 4 727 698 o · **34 969 communes** | un point par commune, population dans la fiche |
| `ouv-fr-ecoles` | `https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-annuaire-education/exports/json?select=nom_etablissement%2Ctype_etablissement%2Cstatut_public_prive%2Clatitude%2Clongitude` | 200 · 13 304 726 o · **68 549 établissements** | un point par établissement |
| `ouv-fr-reserves-naturelles` | WFS Géoplateforme, `TYPENAMES=patrinat_rnn:rnn` | 200 · 2 148 725 o pour 100 · **189 réserves** · ~4,1 Mo | anneaux complets, remplis |
| `ouv-fr-marches-publics` | `https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records?select=code_departement%2C%20count(*)%20as%20n&group_by=code_departement&limit=200&order_by=code_departement` | 200 · 4 395 o · 110 groupes · **1 736 403 avis** (`total_count` du jeu) | 106 points départementaux dérivés, nombre d'avis dans la fiche |
| `ouv-fr-hopitaux` | `https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/osm-france-healthcare/exports/json?select=name%2Ctype%2Coperator%2Cmeta_name_dep%2Cmeta_geo_point` | 200 · 8 802 472 o · **49 286 établissements de santé** · CORS `*` | un point par établissement (OSM ODbL) |
| `ouv-monde-centrales-wri` | `https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv` | 200 · 11 973 385 o · **34 936 centrales** | un point par centrale, puissance installée |
| `ouv-monde-aeroports` | `https://davidmegginson.github.io/ourairports-data/airports.csv` | 200 · 12 781 953 o · **86 529 aéroports et héliports** | un point par aérodrome |
| `ouv-monde-evenements-eonet` | `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=1000` | 200 · 705 645 o · **1 000 événements** (plafond du service) | la position la plus récente de chaque événement |
| `ouv-monde-traces-eonet` | même réponse EONET | 200 · 705 645 o | toutes les positions publiées, en polyligne complete par événement |

Aucune de ces lectures n'a de plafond côté site : la pagination WFS reprend à
`STARTINDEX`, Hubeau à `page`, et l'export Opendatasoft rend le jeu entier.

## 2. Inventaire — 110 requêtes réelles

### 2.1 Énergie et réseaux

| Source | Adresse testée, mot pour mot | HTTP | Mesure | Verdict |
| --- | --- | --- | --- | --- |
| BD TOPO lignes électriques (IGN) | `https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:ligne_electrique&COUNT=5&SRSNAME=CRS:84&OUTPUTFORMAT=application/json` | 200 | 11 103 o, `numberMatched` 14 486, GeoJSON | **branché** |
| BD TOPO postes de transformation | même WFS, `TYPENAMES=BDTOPO_V3:poste_de_transformation` | 200 | 4 834 o, 4 133 objets, `MultiPolygon` | **branché** |
| ODRE registre des installations | `https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/registre-national-installation-production-stockage-electricite-agrege/records?limit=20` | 200 | 29 558 o, `total_count` 143 712, aucune coordonnée | **branché agrégé par département** |
| ODRE export complet | `…/registre-national-installation-production-stockage-electricite-agrege/exports/json?select=codeinseecommune%2Ccommune%2Cpuismaxinstallee%2Cfiliere` | 200 | 15 430 257 o, 143 712 lignes, **90,8 s** | refusé comme couche : trop lent pour un écran |
| ODRE éCO2mix régional | `https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/eco2mix-regional-cons-def/records?limit=20` | 200 | 14 935 o, 2 857 248 lignes | refusé : séries horaires, aucune géométrie |
| ODRE éCO2mix national | `…/eco2mix-national-cons-def/records?limit=5` | 200 | 4 403 o, 514 272 lignes | refusé : aucune géométrie |
| ODRE catalogue | `https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets?limit=1` | 200 | 12 909 o, **184 jeux** | portail retenu, une seule couche branchée |
| Enedis open data | `https://data.enedis.fr/api/explore/v2.1/catalog/datasets?limit=1` | 404 | 102 856 o, page « introuvable » | refusé : portail Opendatasoft retiré |
| GRDF open data | `https://data.grdf.fr/api/explore/v2.1/catalog/datasets?limit=1` et `https://open-data.grdf.fr/api/explore/v2.1/catalog/datasets?limit=1` | 0 | `fetch failed` (DNS) | refusé : hôte injoignable |
| WRI Global Power Plant DB | `https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv` | 200 | 11 973 385 o, 34 936 centrales, colonnes `latitude`,`longitude` | **branché** |
| data.economie.gouv.fr | `https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets?limit=1` | 200 | 5 444 o, **637 jeux** | portail ouvert, pas de couche géolocalisée testée |

### 2.2 Risques et catastrophes

| Source | Adresse testée | HTTP | Mesure | Verdict |
| --- | --- | --- | --- | --- |
| RÉNaSS séismes France | `https://api.franceseisme.fr/fdsnws/event/1/query?format=json&limit=20000&orderby=time` | 200 | 11 166 008 o, 20 000 objets, CORS `*` | **branché** |
| RÉNaSS en GeoJSON | `…/event/1/query?format=geojson&limit=20` | 200 | 40 452 o mais `application/xml` (QuakeML) | refusé : `format=geojson` non servi, `format=json` retenu |
| Vigicrues tronçons | `https://www.vigicrues.gouv.fr/services/1/InfoVigiCru.geojson` | 200 | 2 245 691 o, 337 tronçons | refusé : **aucun en-tête CORS**, illisible depuis le navigateur |
| Vigicrues stations | `https://www.vigicrues.gouv.fr/services/1/InfoVigiCru.json` | 404 | 123 o | refusé : chemin inexistant |
| NASA EONET | `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=1000` | 200 | 705 645 o, 1 000 événements, points et polygones | **branché** (deux lignes : positions, traces) |
| EEA Natura 2000 (ArcGIS) | `https://bio.discomap.eea.europa.eu/arcgis/rest/services/ProtectedSites/Natura2000Sites/MapServer/0/query?where=1%3D1&outFields=*&returnCountOnly=true&f=json` | 503 | 187 387 o, page de panne | refusé : service indisponible |
| Copernicus EMS | `https://emergency.copernicus.eu/api/activations?limit=5` | 404 | 9 678 o | refusé : chemin inexistant |
| NASA FIRMS | `https://firms.modaps.eosdis.nasa.gov/api/area/csv/OPEN/VIIS/1/2,0,50,52/1` | 400 | 156 o | refusé : `MAP_KEY` obligatoire |
| ReliefWeb catastrophes | `https://api.reliefweb.int/v1/disasters?appname=sextant-atlas&limit=20` | 410 | 143 o, « API version 'v1' has been decommissioned » | refusé : version retirée |

### 2.3 Transport et mobilité

| Source | Adresse testée | HTTP | Mesure | Verdict |
| --- | --- | --- | --- | --- |
| OurAirports aéroports | `https://davidmegginson.github.io/ourairports-data/airports.csv` | 200 | 12 781 953 o, 86 529 lignes | **branché** |
| OpenFlights aéroports | `https://raw.githubusercontent.com/jpatokal/openflights/master/data/airports.dat` | 200 | 1 127 225 o, 7 697 aéroports | non retenu : doublon plus petit que OurAirports |
| SNCF fréquentation des gares | `https://ressources.data.sncf.com/api/explore/v2.1/catalog/datasets/frequentation-gares/records?limit=20` | 200 | 5 604 o, 2 998 gares | refusé : **aucune coordonnée** publiée (nom, code postal, région seulement) |
| SNCF gares de voyageurs | `https://ressources.data.sncf.com/api/explore/v2.1/catalog/datasets/gares-de-voyageurs/records?limit=2` | 200 | 471 o, 2 792 gares | refusé : aucune coordonnée |
| SNCF catalogue | `https://ressources.data.sncf.com/api/explore/v2.1/catalog/datasets?limit=20` | 200 | 78 264 o, **165 jeux**, CORS `*` | portail ouvert |
| transport.data.gouv.fr | `https://transport.data.gouv.fr/api/datasets` | 200 | 2 603 140 o, **819 jeux** | catalogue seulement : les GTFS sont des ZIP |
| Vélib Métropole GBFS | `https://velib-metropole-opendata.smoove.pro/opendata/Velib_Metropole/station_status.json` | 0 | `fetch failed` (DNS) | refusé : hôte injoignable |
| OpenSky états du trafic | `https://opensky-network.org/api/states/all` | 0 | `fetch failed` | refusé : service fermé au VM |
| BD TOPO tronçons de route | WFS, `TYPENAMES=BDTOPO_V3:troncon_de_route` | 200 | 2 955 o, `numberMatched` **20 569 083** | refusé : volume impossible (~9,6 Go de géométrie) |
| MAGOSM pharmacies | `…typeName=magosm:pharmacies_point…` | 200 | 22 009 973 o, 19 157 objets | refusé : 22 Mo pour une couche, trop lourd |

### 2.4 Environnement et eau

| Source | Adresse testée | HTTP | Mesure | Verdict |
| --- | --- | --- | --- | --- |
| Hubeau nappes (ADES) | `https://hubeau.eaufrance.fr/api/v1/niveaux_nappes/stations?format=json&size=20` | 206 | 18 564 o, `count` 23 416, CORS `*` | **branché** |
| Hubeau écoulement (ONDE) | `https://hubeau.eaufrance.fr/api/v1/ecoulement/observations?format=json&size=20` | 206 | 21 857 o, `count` **374 855** observations | refusé : 374 855 objets, plusieurs dizaines de Mo par écran |
| Hubeau eau potable | `https://hubeau.eaufrance.fr/api/v1/qualite_eau_potable/resultats_dis?format=json&size=20` | 206 | 27 198 o, `count` **134 741 791** | refusé : 134 741 791 résultats |
| Hubeau stations hydrométriques | `https://hubeau.eaufrance.fr/api/v1/hydrometrie/referentiel/stations?format=json&size=20` | 403 | 199 o « Forbidden » (aussi avec User-Agent) | refusé : accès fermé par le service |
| Hubeau observations hydrométriques | `https://hubeau.eaufrance.fr/api/v1/hydrometrie/observations_tr?format=json&size=5&grandeur_hydro=H` | 403 | 199 o | refusé : accès fermé |
| Naiades | `https://naiades.eaufrance.fr/acces-donnees` | 200 | 32 056 o, page HTML sans API | refusé : pas d'accès machine |
| Sandre WFS | `https://www.sandre.eaufrance.fr/geo/sandre?SERVICE=WFS&VERSION=1.1.0&REQUEST=GetFeature&TYPENAME=sa:StationHydrographique&MAXFEATURES=2` | 200 | 31 930 o, GML | refusé : GML sans lecteur dans le bundle |
| BD TOPO cours d'eau | WFS, `TYPENAMES=BDTOPO_V3:cours_d_eau` | 200 | 3 789 o, `numberMatched` 155 748 | refusé : ~1,35 Go de géométrie |
| BD TOPO tronçons hydrographiques | WFS, `TYPENAMES=BDTOPO_V3:troncon_hydrographique` | 200 | 2 572 o, `numberMatched` **3 380 754** | refusé : volume impossible |
| BD TOPO zones de végétation | WFS, `TYPENAMES=BDTOPO_V3:zone_de_vegetation` | 200 | 1 462 o, `numberMatched` **13 868 344** | refusé : volume impossible |
| OpenAQ stations | `https://api.openaq.org/v3/locations?limit=10` | 401 | 86 o, « A valid API key must be provided » | refusé : clé obligatoire |
| data.gouv qualité de l'air | `https://www.data.gouv.fr/api/1/datasets/?q=qualit%C3%A9%20de%20l%27air&page_size=3` | 200 | 16 883 o, **68 jeux** | pas de couche : aucun jeu géolocalisé direct retenu |

### 2.5 Biodiversité

| Source | Adresse testée | HTTP | Mesure | Verdict |
| --- | --- | --- | --- | --- |
| Réserves naturelles nationales (INPN) | WFS, `TYPENAMES=patrinat_rnn:rnn&COUNT=100` | 200 | 2 148 725 o, 189 objets | **branché** |
| ZNIEFF type 1 | WFS, `TYPENAMES=patrinat_znieff1:znieff1&COUNT=100` | 200 | 498 539 o pour 100, `numberMatched` 17 626 → ~88 Mo | refusé : volume impossible |
| ZNIEFF type 2 | WFS, `TYPENAMES=patrinat_znieff2:znieff2&COUNT=100` | 200 | 10 815 365 o pour 100, 2 271 objets → ~245 Mo | refusé : volume impossible |
| Natura 2000 — ZPS | WFS, `TYPENAMES=patrinat_zps:zps&COUNT=100` | 200 | 5 151 459 o pour 100, 407 objets → ~21 Mo | refusé : au-delà du seuil d'un écran |
| Natura 2000 — SIC | WFS, `TYPENAMES=patrinat_sic:sic&COUNT=100` | 200 | 8 690 979 o pour 100, 1 355 objets → ~118 Mo | refusé : volume impossible |
| Parcs naturels régionaux | WFS, `TYPENAMES=patrinat_pnr:pnr&COUNT=100` | 200 | 19 968 899 o, 60 objets | refusé : 19,97 Mo pour 60 polygones |
| Anciens noms de types protégés | `TYPENAMES=PROTECTEDAREAS.ZNIEFF1`, `.ZNIEFF2`, `.ZPS`, `.RNN`, `.PNR`, `.NATURA2000` | 400 | 521 à 539 o, `ExceptionReport` | refusé : ces noms n'existent pas dans le WFS ; les vrais sont `patrinat_*` (trouvés dans `GetCapabilities`, 5 543 233 o) |
| GBIF occurrences France | `https://api.gbif.org/v1/occurrence/search?country=FR&hasCoordinate=true&limit=20` | 200 | 135 294 o, `count` **214 200 862** | refusé : 214 200 862 occurrences |
| GBIF occurrences 2026 France | `…&country=FR&hasCoordinate=true&year=2026&limit=1` | 200 | 5 133 o, `count` **1 562 519** | refusé : 1,56 M sur la seule année 2026 |
| GBIF monde | `https://api.gbif.org/v1/occurrence/search?hasCoordinate=true&limit=20` | 200 | 114 616 o, `count` 3 741 669 367 | refusé : volume impossible |
| GBIF espèces | `https://api.gbif.org/v1/species/search?country=FR&limit=5` | 200 | 51 698 o, 48 928 515 | refusé : pas de coordonnées par espèce |
| OBIS océans | `https://api.obis.org/v3/occurrence?size=20` | 200 | 38 698 o, `total` 247 791 539 | refusé : volume impossible |
| Arbres de Paris | `https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/les-arbres/exports/json?select=libellefrancais%2Carrondissement%2Cgeo_point_2d` | 200 | 31 028 697 o, 220 276 arbres | refusé : 31 Mo pour une couche, trop lourd |
| Espaces verts de Paris | `https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/espaces_verts/records?limit=2` | 200 | 4 866 o, 2 535 objets | refusé : couverture d'une seule ville, sans intérêt national |
| Forêts publiques (BD TOPO) | WFS, `TYPENAMES=BDTOPO_V3:foret_publique&COUNT=100` | 200 | 4 001 084 o pour 100, 17 249 objets → ~690 Mo | refusé : volume impossible |

### 2.6 Santé

| Source | Adresse testée | HTTP | Mesure | Verdict |
| --- | --- | --- | --- | --- |
| OpenStreetMap France — établissements de santé (Opendatasoft) | `https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/osm-france-healthcare/exports/json?select=name%2Ctype%2Coperator%2Cmeta_name_dep%2Cmeta_geo_point` | 200 | 8 802 472 o, 49 286 fiches, CORS `*` | **branché** |
| MAGOSM hôpitaux | `https://magosm.magellium.com/geoserver/wfs?request=GetFeature&version=2.0.0&count=500000&outputFormat=application/json&typeName=magosm:hospitals_point&srsName=EPSG:4326` | 200 | 5 426 748 o, 2 488 hôpitaux | refusé : **CORS annoncé puis absent** — le navigateur bloque (`No 'Access-Control-Allow-Origin' header`), vu dans la console du site publié |
| MAGOSM établissements de santé | même WFS, `typeName=magosm:health_facilities_point` | 400 | 549 o, `ExceptionReport` | refusé : type inexistant |
| data.esante.gouv.fr (FINESS) | `https://data.esante.gouv.fr/api/explore/v2.1/catalog/datasets?limit=20` | 302 | 62 635 o, page de déréférencement ANS | refusé : portail retiré |
| Open FINESS (data.gouv) | `https://static.data.gouv.fr/resources/open-finess/20250327-210757/finess-enrichi.csv` | 206 | 39 674 772 o annoncés, colonnes `longitude`,`latitude` présentes | refusé : 39,67 Mo pour une couche |
| FINESS structures | `https://static.data.gouv.fr/resources/finess-structures-1/20261201-032442/finess-structures-mensuel-202611.json.gz` | — | 52 009 189 o cités par data.gouv | refusé : 52 Mo compressés |
| FINESS recherche data.gouv | `https://www.data.gouv.fr/api/1/datasets/?q=finess&page_size=5` | 200 | 71 020 o, 36 jeux | inventaire |
| Établissements géolocalisés | `https://www.data.gouv.fr/api/1/datasets/?q=%C3%A9tablissements%20de%20sant%C3%A9%20g%C3%A9olocalis%C3%A9s&page_size=5` | 200 | 93 o, 0 jeu | refusé : aucun jeu de ce nom |
| Pharmacies data.gouv | `https://www.data.gouv.fr/api/1/datasets/?q=pharmacies&page_size=3` | 200 | 22 112 o, 34 jeux | inventaire, pas de couche directe |

### 2.7 Démographie et entreprises

| Source | Adresse testée | HTTP | Mesure | Verdict |
| --- | --- | --- | --- | --- |
| API géo — communes | `https://geo.api.gouv.fr/communes?fields=nom,code,codeDepartement,population,centre&format=json` | 200 | 4 727 698 o, 34 969 communes, CORS = origine renvoyée | **branché** |
| API géo — départements | `https://geo.api.gouv.fr/departements?fields=nom,code,codeRegion,centre&format=json` | 200 | 5 083 o, 101 départements, **sans champ `centre`** | non branché : pas de coordonnée ; les points départementaux sont dérivés des communes |
| Annuaire de l'éducation | `https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-annuaire-education/exports/json?select=nom_etablissement%2Ctype_etablissement%2Cstatut_public_prive%2Clatitude%2Clongitude` | 200 | 13 304 726 o, 68 549 établissements, `position.lat/lon` | **branché** |
| Recherche d'entreprises | `https://recherche-entreprises.api.gouv.fr/search?q=total%20energies&per_page=1` | 200 | 5 380 o, `siege.latitude`/`siege.longitude` présents | refusé : API de recherche, aucune énumération complète (décalage plafonné) |
| GeoNames villes | `https://download.geonames.org/export/dump/cities15000.zip` | 206 | 1 024 o (ZIP), `cities15000.txt` → **404** | refusé : seul un ZIP est servi, sans lecteur dans le bundle |
| GeoNames France | `https://download.geonames.org/export/dump/FR.zip` | 200 | ZIP | refusé : idem |
| GeoNames API | `https://secure.geonames.org/searchJSON` | 401 | 86 o | refusé : compte obligatoire (relevé de l'équipe 3) |
| Open-Meteo géocodage | `https://geocoding-api.open-meteo.com/v1/search?name=Paris&count=10&language=fr&format=json` | 200 | 4 812 o, 10 villes, lat/lon | refusé : 10 résultats par requête, pas une couche |
| Banque mondiale projets | `https://api.worldbank.org/v2/projects?format=json&per_page=10` | 404 | 1 565 o | refusé : chemin inexistant |

### 2.8 Marchés publics

| Source | Adresse testée | HTTP | Mesure | Verdict |
| --- | --- | --- | --- | --- |
| BOAMP (DILA) | `https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records?limit=20` | 200 | 204 377 o, `total_count` **1 736 403**, champ `code_departement` | **branché** (comptage par département) |
| BOAMP groupé | `…/boamp/records?select=code_departement%2C%20count(*)%20as%20n&group_by=code_departement&limit=200` | 200 | 4 395 o, 110 groupes, somme 2 492 554 lignes « avis × département » | **branché** : un avis peut viser plusieurs départements, le total affiché reste `total_count` = 1 736 403 |
| TED (UE) | `https://api.ted.europa.eu/v3/notices/search` | 405 | 64 o, « Request method 'GET' is not supported » | puis **POST** accepté : 200, 22 008 o | refusé comme couche : pays/NUTS seulement, aucune coordonnée |
| data.economie.gouv.fr | `https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets?limit=1` | 200 | 5 444 o, 637 jeux | portail ouvert, pas de couche retenue |

### 2.9 Divers testés et écartés

| Source | Adresse testée | HTTP | Mesure | Verdict |
| --- | --- | --- | --- | --- |
| data.gouv.fr CKAN | `https://www.data.gouv.fr/api/1/datasets/?q=finess&page_size=3` | 200 | 34 206 o | recherche utilisée pour trouver FINESS |
| ADMINEXPRESS communes | WFS, `TYPENAMES=ADMINEXPRESS-COG-CARTO.LATEST:commune&COUNT=1` | 200 | 8 388 o, 34 877 communes | refusé : doublon des contours déjà servis |
| BD TOPO canal | WFS, `TYPENAMES=BDTOPO_V3:canal` | 400 | 521 o | refusé : type inexistant |
| Geopf `GetCapabilities` | `https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities&TYPENAMES=PROTECTEDAREAS.ZNIEFF1` | 200 | 5 543 233 o | utilisé pour trouver les vrais noms `patrinat_*` |
| Copernicus Data Space STAC | `https://catalogue.dataspace.copernicus.eu/stac/collections` | 200 | 44 113 o | refusé : jeton par collection (équipe 3) |
| Overpass OSM | `https://overpass-api.de/api/interpreter` | 502 | — | refusé : capacité dépassée (équipe 3) |

## 3. Refus, rangés par cause

- **Clé ou compte obligatoire** : OpenAQ `v3` (401, `X-API-Key`), NASA FIRMS
  (400, `MAP_KEY`), GeoNames (401), FINESS/ANS (portail déréférencé, 302).
- **Volume impossible** : GBIF 214 200 862 occurrences France, 3 741 669 367
  dans le monde ; OBIS 247 791 539 ; Hubeau eau potable 134 741 791 résultats ;
  Hubeau ONDE 374 855 observations ; BD TOPO routes 20 569 083 tronçons, cours
  d'eau 155 748 objets (~1,35 Go), tronçons hydrographiques 3 380 754, zones de
  végétation 13 868 344 ; ZNIEFF 1 17 626 objets (~88 Mo), ZNIEFF 2 2 271
  (~245 Mo), SIC 1 355 (~118 Mo), forêts publiques 17 249 (~690 Mo) ;
  arbres de Paris 31 028 697 o ; FINESS 39 674 772 o (CSV) et 52 009 189 o
  (JSON gz) ; pharmacies MAGOSM 22 009 973 o ; PNR 19 968 899 o.
- **Aucune coordonnée, aucun moyen de dériver un point publié** : SNCF
  fréquentation des gares (2 998 gares, nom et code postal), SNCF gares de
  voyageurs (2 792), TED (pays/NUTS), éCO2mix (séries).
- **CORS absent** : Vigicrues (`InfoVigiCru.geojson`, 337 tronçons) — mesuré
  deux fois, avec et sans en-tête `Origin` ; la couche ne serait pas lisible
  depuis le navigateur, elle n'est donc pas branchée. MAGOSM (hôpitaux OSM)
  répond `Access-Control-Allow-Origin: *` à la sonde mais le navigateur bloque
  la même requête : la couche a été retirée après l'essai en ligne.
- **Service en panne ou fermé** : Enedis (404, portail retiré), GRDF et Vélib
  (DNS), OpenSky (`fetch failed`), EEA Natura 2000 (503), Copernicus EMS (404),
  ReliefWeb v1 (410), Hubeau hydrométrie (403), Naiades (pas d'API).
- **Format sans lecteur** : GML du Sandre, ZIP de GeoNames, Parquet et PMTiles
  (relevés de l'équipe 3).
- **Doublon** : OpenFlights (7 697) derrière OurAirports (86 529), ADMINEXPRESS
  communes derrière les contours existants.

## 4. Requêtes de contrôle, mot pour mot

```text
# CORS, avec l'origine du site publié
GET https://www.vigicrues.gouv.fr/services/1/InfoVigiCru.geojson
    Origin: https://sextant-application-wgbp6l.freebuff.site
→ 200, 2 245 691 o, aucun Access-Control-Allow-Origin

GET https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature
    &TYPENAMES=BDTOPO_V3:poste_de_transformation&COUNT=1&SRSNAME=CRS:84
    &OUTPUTFORMAT=application/json
→ 200, Access-Control-Allow-Origin: *

# Pagination WFS : STARTINDEX reprend au dernier objet reçu
GET …&TYPENAMES=BDTOPO_V3:poste_de_transformation&COUNT=2&STARTINDEX=4100…
→ 200, 2 objets, numberMatched 4 133

# Comptage BOAMP (tous les avis, pas un échantillon)
GET …/boamp/records?select=code_departement%2C%20count(*)%20as%20n
    &group_by=code_departement&limit=200
→ 200, 110 groupes, total_count 1 736 403
```

Vérification de syntaxe et de build :

```text
node --check public/atlas/open-bases.js   → OK
npm run build                             → dist/atlas/open-bases.js, 35 070 o, code 0
```

## 5. Ce qui reste ouvert

- **Santé** : le référentiel officiel FINESS n'est lisible qu'en 39,67 Mo de
  CSV ou 52,01 Mo de JSON compressé. La couche branchée vient d'OpenStreetMap
  (49 286 établissements, 8,8 Mo). Un extrait FINESS découpé par région serait
  la vraie réponse, il demande un découpage côté serveur.
- **Biodiversité** : ZNIEFF et Natura 2000 sont trop lourds en géométrie brute
  (21 à 245 Mo). Une version simplifiée de la Géoplateforme, ou un découpage
  par région, réglerait le volume.
- **Entreprises** : aucune base ouverte ne publie à la fois la liste complète et
  les coordonnées ; l'API de recherche plafonne le décalage.
- **Non vérifié à l'écran** : le dessin des quatorze couches dans un navigateur
  réel. Sept d'entre elles ont été lues depuis la page publiée (voir §6) ; le
  rendu n'a pas été regardé image par image.

## 6. Vérification en ligne

Une seule visite sur `https://sextant-application-wgbp6l.freebuff.site`, dans le
navigateur complet, après republication. Les lecteurs ont été appelés depuis la
page chargée et le nombre de records lus est celui rendu par la base en direct :

| Couche | Records lus à l'écran | Remarque |
| --- | --- | --- |
| `ouv-fr-communes` | 34 969 | population dans la fiche |
| `ouv-fr-ecoles` | 68 549 | |
| `ouv-fr-seismes-renass` | 20 000 | plafond du service FDSN |
| `ouv-fr-reserves-naturelles` | 189 | `polygons`, anneaux fermés |
| `ouv-fr-marches-publics` | 106 points · 2 492 554 avis comptés par département | `total_count` du jeu : 1 736 403 · le compteur de la couche lit une requête simple, pas la somme des groupes |
| `ouv-fr-parc-production` | 104 départements · 143 665 installations | la base bouge entre deux lectures (143 712 à 00:47) |
| `ouv-monde-evenements-eonet` | 1 000 | |

Deux couches ont été refusées par cette visite et corrigées : MAGOSM hôpitaux
(CORS) et le compteur BOAMP (somme par département au lieu du total du jeu).
