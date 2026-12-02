# Cent sources live plotables — catalogue pour un projet type Sextant

**Objet.** Une centaine de flux publics, cartographiables ou traçables, classés selon les **16 familles de couches** du dossier ATLAS/STARNET (vol. 02) et alignés sur la logique de Sextant : un point, une ligne, un polygone ou une série, un rythme, une règle vérifiable.

**Méthode.** 113 endpoints ont été appelés une fois le **2 décembre 2026** depuis un réseau cloud. **85** ont répondu en 2xx ; **17** sont en ligne mais exigent une clé ou un appel authentifié ; **11** n'ont pas répondu en succès pour une autre raison (502, quota, restriction géographique, appel incomplet). Une réponse HTTP prouve que l'endpoint existe, **pas** que la donnée est fraîche, complète, ni que ses droits autorisent l'usage prévu.

**Complément — couches live branchées dans le dépôt.** Le même travail a été poussé dans `sextant/` : **1 135 flux live** confirmés par une collecte réelle le 2 décembre 2026, regroupés en **43 couches** (39 autonomes + 4 couches-monde : vélo en libre-service, positions, retards, alertes), 82 entrées de registre et 143 couches au catalogue. Détail des lots, des refus et des preuves : [`sextant/docs/LIVE-SOURCES.md`](sextant/docs/LIVE-SOURCES.md) et [`sextant-live/BRANCHEMENT.md`](sextant-live/BRANCHEMENT.md).

**Lecture des colonnes.** *Tracé* = ce que l'on peut dessiner ou mettre en série. *Règle logique* = un exemple de condition directement calculable sur le flux, pas une recommandation métier. *Sonde* = statut HTTP observé ; `clé` signifie que la source est vivante mais requiert un compte gratuit ou payant.

## Ce que « plotable en logique » veut dire ici

Une source n'entre dans le catalogue que si elle produit au moins une **grandeur comparable dans le temps ou dans l'espace** et un **attribut de décision**. Cinq familles de règles suffisent à couvrir l'usage :

| Type de règle | Forme | Exemple pris dans le catalogue |
|---|---|---|
| Seuil | `valeur > x` | vent > 15 m/s → opération suspendue (Open-Meteo) ; PM2,5 > 25 µg/m³ → activité réduite |
| Proximité | `distance(objet, zone) < d` | alerte NWS ∩ emprise de chantier ; foyer FIRMS à moins de 10 km d'un actif |
| Appartenance | `objet ∈ zone` | parcelle PLUTO en zonage industriel ; navire dans une zone EMODnet restreinte |
| Fraîcheur | `now − known_at > Δ` | AIS muet depuis 6 h ; note OSM non résolue depuis 30 j ; dépôt SEC de plus de 7 j |
| Cohérence croisée | `source A ≠ source B` | deux réseaux ADS-B en désaccord ; prix Land Registry > 2 × médiane ; écart FMI / Banque mondiale > 2 % |

## Les douze ensembles à brancher d'abord

Ils couvrent le socle recommandé par le dossier — géographie, établissements, nautisme, météo, missions — et se recoupent entre eux, ce qui permet de tester la logique avant d'ajouter du volume.

| Ensemble | Sources | Pourquoi en premier |
|---|---|---|
| Météo et aléas | Open-Meteo (4 API), MET Norway, NWS | Quatre familles de règles pour un seul branchement, sans clé |
| Maritime | NOAA CO-OPS, NDBC, EMODnet WFS, UN/LOCODE | Marées, houle, câbles et codes portuaires : le terrain nautique de Sextant |
| Aviation | OpenSky, adsb.lol, adsb.fi, METAR | Recoupement de trois réseaux : première vraie règle de cohérence croisée |
| Bâti et parcelles | IGN WFS, Overture, NYC PLUTO, Microsoft Buildings | Emprise, usage, hauteur : la base du calcul de faisabilité |
| Entreprises | recherche-entreprises, GLEIF, SEC EDGAR | Établissement, entité juridique, dépôt réglementaire : trois granularités |
| Observation | Earth Search, Planetary Computer, Copernicus, GIBS | Imagerie récente et datée, avec filtre de nuages |
| Énergie | Carbon Intensity, NESO, Energi Data, ERCOT | Séries horaires courtes, idéales pour tester les seuils |
| Risques | GDACS, EONET, USGS, EMSC, FEMA | Quatre échelles d'alerte, du global au comté |
| Capacités | Open Charge Map, NREL, CityBikes, GBFS, ParkenDD | Disponibilité réelle, pas seulement l'infrastructure |
| Projets immobiliers | Permis NYC, Chicago, Austin, Inside Airbnb | Le pipeline amont d'un projet, avant qu'il n'existe |
| Emploi | France Travail, ESCO, USAJOBS, Himalayas | Compétence, offre, salaire : la capacité de main-d'œuvre |
| Missions | HDX, UNHCR, WHO, IATI | Le vocabulaire des résultats et des engagements |

## Géographie de référence — 8 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [OpenStreetMap Nominatim](https://nominatim.openstreetmap.org/search?q=Paris&format=json&limit=1) | Géocodage d'un lieu, d'une adresse ou d'un nom | temps réel | Libre | Score de correspondance < 0,6 → revue humaine | ODbL | 200 |
| 2 | [Photon (Komoot)](https://photon.komoot.io/api/?q=Berlin&limit=1) | Géocodage flou, tolérant aux fautes | temps réel | Libre | Aucun résultat → repli Nominatim | ODbL | 200 |
| 3 | [Overpass API (OSM)](https://overpass-api.de/api/interpreter?data=%5Bout%3Ajson%5D%3Bnode%2850.7%2C7.1%2C50.8%2C7.2%29%3Bout%201%3B) | Objets OSM par tags dans une emprise (quais, bornes, POI) | temps réel | Libre | Densité d'objets > seuil → zone équipée | ODbL | 502 |
| 4 | [Open-Elevation](https://api.open-elevation.com/api/v1/lookup?locations=41.161758,-8.583933) | Altitude d'un point, profil de terrain | statique | Libre | Altitude > seuil → contrainte d'accès | Données SRTM, domaine public | 200 |
| 5 | [OpenTopoData](https://api.opentopodata.org/v1/srtm30m?locations=47.01,10.2) | Altitude et pente sur plusieurs jeux | statique | Libre | Pente calculée > 15 % → véhicule inadapté | SRTM, domaine public | 200 |
| 6 | [geo.api.gouv.fr](https://geo.api.gouv.fr/communes?nom=Paris&fields=nom,code,centre&format=json) | Communes, départements, régions françaises | statique | Libre | Commune sans centroïde → exclue du calcul | Licence Ouverte 2.0 | 200 |
| 7 | [Base Adresse Nationale](https://api-adresse.data.gouv.fr/search/?q=8+bd+du+port&limit=1) | Adresses géocodées et bâtiments (BAN) | statique | Libre | Score < 0,6 → adresse à revérifier | Licence Ouverte 2.0 | 200 |
| 8 | [Overture Maps (S3, PMTiles)](https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&max-keys=1) | Bâtiments, lieux, routes, limites mondiales | mensuel | Libre | Bâtiment absent d'Overture → compléter par OSM | ODbL / CDLA | 200 |

## Bâtiments et parcelles — 4 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [IGN Géoplateforme WFS](https://data.geopf.fr/wfs/ows?SERVICE=WFS&REQUEST=GetCapabilities) | Parcelles cadastrales, bâti, courbes de niveau (France) | mensuel | Libre | Surface bâtie / parcelle > seuil → densification | Licence Ouverte 2.0 | 200 |
| 2 | [NYC PLUTO](https://data.cityofnewyork.us/resource/64uk-42ks.json?$limit=1) | Emprise, usage, hauteur et zonage des parcelles de New York | trimestriel | Libre | Usage réel ≠ zonage → incohérence à instruire | NYC Open Data | 200 |
| 3 | [Microsoft Building Footprints](https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv) | Emprises de bâtiments mondiales (index de tuiles) | annuel | Libre | Emprise > seuil → site industriel candidat | CDLA Permissive 2.0 | 200 |
| 4 | [Google Open Buildings](https://openbuildings-public-dot-gweb-research.uw.r.appspot.com/public/tiles.geojson) | Bâtiments détectés par satellite (Afrique, Asie du Sud, Amérique latine) | annuel | Libre | Confiance < 0,7 → ne pas compter dans un total | CC BY 4.0 / ODbL | 200 |

## Entreprises et établissements — 5 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [recherche-entreprises.api.gouv.fr](https://recherche-entreprises.api.gouv.fr/search?q=carrefour&per_page=1) | Entreprises françaises, état, effectif, adresses | quotidien | Libre | Établissement cessé → retiré de la carte | Licence Ouverte 2.0 | 200 |
| 2 | [INSEE Sirene](https://api.insee.fr/api-sirene/3.11/siret?q=entrepriseUniteLegale:552100554) | Répertoire officiel des entreprises et établissements | quotidien | Clé gratuite | Établissement fermé → contrepartie à requalifier | Licence Ouverte 2.0 | clé (401) |
| 3 | [GLEIF LEI](https://api.gleif.org/api/v1/lei-records?page%5Bsize%5D=1) | Identifiants LEI, statut, adresses des entités juridiques | quotidien | Libre | LEI expiré → contrepartie non conforme | CC0 1.0 | 200 |
| 4 | [SEC EDGAR Submissions](https://data.sec.gov/submissions/CIK0000320193.json) | Dépôts réglementaires des sociétés cotées américaines | quotidien | Libre (User-Agent) | Dépôt 8-K < 7 jours → événement à suivre | Domaine public US | 200 |
| 5 | [OpenCorporates](https://api.opencorporates.com/v0.4/companies/search?q=test&per_page=1) | Registre d'entreprises multi-pays et dirigeants | mensuel | Clé gratuite | Société radiée → risque de contrepartie | ODbL (API sous conditions) | clé (401) |

## Capacités et disponibilités — 5 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [Open Charge Map](https://api.openchargemap.io/v3/poi/?output=json&maxresults=1) | Bornes de recharge électrique, connecteurs, statut | temps réel | Clé gratuite | Borne hors service → exclue du calcul de trajet | CC BY-SA 4.0 | clé (403) |
| 2 | [NREL Alternative Fuel Stations](https://developer.nrel.gov/api/alt-fuel-stations/v1.json?api_key=DEMO_KEY&limit=1) | Stations carburants alternatifs et bornes (USA) | quotidien | Clé gratuite | Connecteur absent → trajet impossible | Domaine public US | réseau |
| 3 | [CityBikes](https://api.citybik.es/v2/networks) | Réseaux de vélos en libre-service et stations | temps réel | Libre | Vélos disponibles = 0 → station saturée | CC BY 4.0 / ODbL selon opérateur | 200 |
| 4 | [GBFS (MobilityData)](https://raw.githubusercontent.com/MobilityData/gbfs/master/systems.csv) | Index mondial des flux GBFS (vélos, trottinettes) | temps réel | Libre | Dock vide → rééquilibrage à planifier | CC BY 4.0 | 200 |
| 5 | [ParkenDD](https://api.parkendd.de/) | Occupation des parkings de plusieurs villes européennes | temps réel | Libre | Occupation > 90 % → tarification ou délestage | Données ouvertes par ville | 200 |

## Mobilité terrestre — 8 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [TomTom Traffic Flow](https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json?point=52.4,4.9&key=DEMO) | Vitesse réelle et référence sur le réseau routier | temps réel | Clé payante | Vitesse < 50 % de la référence → congestion | TomTom ToS | clé (401) |
| 2 | [HERE Traffic](https://data.traffic.hereapi.com/v7/flow?in=bbox:13.3,52.4,13.5,52.6&apiKey=DEMO) | Flux, fermetures et incidents routiers | temps réel | Clé payante | Fermeture signalée → reroutage | HERE ToS | clé (401) |
| 3 | [OSRM (démo publique)](https://router.project-osrm.org/route/v1/driving/13.388,52.517;13.397,52.529?overview=false) | Itinéraires, durées et distances routières | temps réel | Libre | Durée > 1,3 × médiane → itinéraire dégradé | Logiciel BSD, données ODbL | 200 |
| 4 | [Autobahn App API](https://verkehr.autobahn.de/o/autobahn/) | Chantiers, fermetures, webcams et alertes du réseau allemand | temps réel | Libre | Chantier > 30 jours → contrainte planifiée | DL-DE-BY 2.0 | 200 |
| 5 | [TfL Unified API](https://api.tfl.gov.uk/Line/Mode/tube/Status) | État des lignes, perturbations et arrêts de Londres | temps réel | Libre | Ligne suspendue → repli bus | TfL Open Data | 200 |
| 6 | [BART API](https://api.bart.gov/api/etd.aspx?cmd=etd&orig=ALL&key=MW9S-E7SL-26DU-VV8V&json=y) | Départs en temps réel du métro de San Francisco | temps réel | Libre (clé démo) | Retard > 10 min → alerte | BART, termes ouverts | 200 |
| 7 | [Entur JourneyPlanner](https://api.entur.io/journey-planner/v3/graphql?query=%7B__typename%7D) | Horaires et perturbations des transports norvégiens | temps réel | Libre (client id, POST) | Correspondance < 5 min → risque de rupture | CC BY 4.0 / NLOD | POST (405) |
| 8 | [Navitia](https://api.navitia.io/v1/coverage/fr-idf/stop_areas?count=1) | Réseaux de transport, arrêts et itinéraires (France et monde) | temps réel | Clé gratuite | Perturbation active → itinéraire de repli | ODbL | clé (401) |

## Maritime et ports — 6 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [NOAA CO-OPS](https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions) | Marées, courants et niveaux d'eau des stations américaines | 6 min | Libre | Marée > seuil → fenêtre de manœuvre | Domaine public US | 200 |
| 2 | [NOAA NDBC (bouées)](https://www.ndbc.noaa.gov/data/realtime2/46001.txt) | Houle, vent et température mesurés en mer | 10 min | Libre | Houle > 2 m → sortie déconseillée | Domaine public US | 200 |
| 3 | [EMODnet Bathymétrie (WMS)](https://ows.emodnet-bathymetry.eu/wms?SERVICE=WMS&REQUEST=GetCapabilities) | Profondeur et relief sous-marin européen | statique | Libre | Profondeur < tirant d'eau → zone interdite | CC BY 4.0 | 200 |
| 4 | [EMODnet Human Activities (WFS)](https://ows.emodnet-humanactivities.eu/wfs?SERVICE=WFS&REQUEST=GetCapabilities) | Câbles, parcs éoliens, dragages, installations portuaires | annuel | Libre | Câble ou parc éolien → restriction de mouillage | CC BY 4.0 | 200 |
| 5 | [Global Fishing Watch](https://gateway.api.globalfishingwatch.org/v3/vessels/search?query=test&limit=1) | Navires de pêche et positions AIS publiées | temps réel | Clé gratuite | AIS éteint > 6 h → comportement suspect | CC BY-NC 4.0 | clé (401) |
| 6 | [UN/LOCODE (CSV)](https://raw.githubusercontent.com/datasets/un-locode/main/data/code-list.csv) | Codes de ports et lieux de commerce mondiaux | semestriel | Libre | Port sans code → jointure impossible | UNECE, données ouvertes | 200 |

## Aviation et logistique — 7 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [OpenSky Network](https://opensky-network.org/api/states/all?lamin=45&lomin=5&lamax=48&lomax=10) | Positions d'aéronefs, altitude, vitesse, cap | 10 s | Libre (compte pour quota) | Altitude 0 + vitesse 0 → appareil au sol | Recherche non commerciale | 200 |
| 2 | [adsb.lol](https://api.adsb.lol/v2/lat/48/lon/2/dist/50) | Positions ADS-B brutes autour d'un point | 1 s | Libre | Pas de position depuis 60 s → perte de contact | ODbL | 200 |
| 3 | [adsb.fi](https://opendata.adsb.fi/api/v2/lat/48/lon/2/dist/50) | Second réseau ADS-B, utile en recoupement | 1 s | Libre | Réception < 50 % → trou de couverture | ODbL | 200 |
| 4 | [FAA NAS Status](https://nasstatus.faa.gov/api/airport-status-information) | Retards, ground stops et fermetures d'aéroports américains | 5 min | Libre (accès filtré) | Ground stop actif → déroutement | Domaine public US | filtré (403) |
| 5 | [Aviation Weather METAR](https://aviationweather.gov/api/data/metar?ids=KJFK&format=json) | Observations météo aéronautiques (vent, visibilité, nuages) | 20 min | Libre | Visibilité < 1 500 m → conditions IFR | Domaine public US | 200 |
| 6 | [OurAirports](https://davidmegginson.github.io/ourairports-data/airports.csv) | Aéroports, pistes, fréquence et type d'exploitation | quotidien | Libre | Piste < 1 200 m → avion incompatible | Domaine public | 200 |
| 7 | [OpenFlights routes](https://raw.githubusercontent.com/jpatokal/openflights/master/data/routes.dat) | Routes aériennes déclarées entre aéroports | annuel | Libre | Route sans exploitation → capacité théorique | ODbL | 200 |

## Météo et aléas — 17 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [Open-Meteo Forecast](https://api.open-meteo.com/v1/forecast?latitude=52.52&longitude=13.41&current=temperature_2m,wind_speed_10m) | Prévision et observation météo mondiales | horaire | Libre | Vent > 15 m/s → opération suspendue | CC BY 4.0 | 200 |
| 2 | [Open-Meteo Air Quality](https://air-quality-api.open-meteo.com/v1/air-quality?latitude=48.85&longitude=2.35&current=pm2_5) | Qualité de l'air (PM2,5, PM10, ozone) | horaire | Libre | PM2,5 > 25 µg/m³ → activité extérieure réduite | CC BY 4.0 | 200 |
| 3 | [Open-Meteo Marine](https://marine-api.open-meteo.com/v1/marine?latitude=43.3&longitude=5.4&current=wave_height) | Houle, température de mer et courants | horaire | Libre | Hauteur de vague > 1,5 m → sortie annulée | CC BY 4.0 | 200 |
| 4 | [Open-Meteo Flood](https://flood-api.open-meteo.com/v1/flood?latitude=48.85&longitude=2.35&daily=river_discharge) | Débit fluvial prévu par bassin | quotidien | Libre | Débit > percentile 90 → risque d'inondation | CC BY 4.0 | 200 |
| 5 | [NWS alerts](https://api.weather.gov/alerts/active?area=CA) | Alertes météo actives et zones concernées | 1 min | Libre (User-Agent) | Alerte active ∩ zone → contrainte | Domaine public US | 200 |
| 6 | [MET Norway Locationforecast](https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=59.9&lon=10.7) | Prévision horaire mondiale (modèle norvégien) | horaire | Libre (User-Agent) | Précipitations > 10 mm/h → chantier arrêté | CC BY 4.0 / NLOD | 200 |
| 7 | [Bright Sky (DWD)](https://api.brightsky.dev/current_weather?lat=52.52&lon=13.4) | Observation météo allemande et prévision | 1 h | Libre | Rafales > 25 m/s → grue à l'arrêt | CC BY 4.0 | 200 |
| 8 | [RainViewer](https://api.rainviewer.com/public/weather-maps.json) | Tuiles radar de précipitations mondiales | 10 min | Libre | Intensité radar > seuil → alerte locale | RainViewer ToS | 200 |
| 9 | [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=KDSM&data=tmpf&year1=2026&month1=12&day1=1&year2=2026&month2=12&day2=1&tz=UTC&format=onlycomma&latlon=no) | Observations horaires de stations météo mondiales | 5 min | Libre | Température < -10 °C → protection des réseaux | IEM, termes ouverts | 200 |
| 10 | [GDACS](https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?fromDate=2026-11-01&toDate=2026-12-01&alertlevel=Orange;Red) | Alertes mondiales (séismes, cyclones, inondations, feux) | 15 min | Libre | Alerte rouge → activation cellule de crise | GDACS / Union européenne | 200 |
| 11 | [NASA EONET](https://eonet.gsfc.nasa.gov/api/v3/events?limit=1) | Événements naturels en cours suivis par la NASA | quotidien | Libre | Événement clos → retiré de la carte | Domaine public US | ? |
| 12 | [USGS Earthquakes](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson) | Séismes mondiaux, magnitude, profondeur | 1 min | Libre | Magnitude > 5 → inspection des infrastructures | Domaine public US | 200 |
| 13 | [EMSC Seismic Portal](https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=1) | Séismes européens et mondiaux, mécanismes au foyer | 1 min | Libre | Profondeur < 10 km → risque de surface | CC BY 4.0 | 200 |
| 14 | [FEMA OpenFEMA](https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries?$top=1) | Déclarations de catastrophe et comtés éligibles (USA) | quotidien | Libre | Déclaration active → éligibilité aux aides | Domaine public US | 200 |
| 15 | [NASA POWER](https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M&community=RE&longitude=2.35&latitude=48.85&start=20261101&end=20261130&format=JSON) | Climat et ensoleillement historiques par point | quotidien | Libre | Gisement solaire < seuil → site non rentable | Domaine public US | 200 |
| 16 | [USGS Water Services](https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060&period=P1D) | Débit et hauteur d'eau des rivières américaines | 15 min | Libre | Débit > seuil d'alerte → restriction de prélèvement | Domaine public US | 200 |
| 17 | [NOAA Storm Prediction Center](https://www.spc.noaa.gov/products/outlook/day1otlk_cat.nolyr.geojson) | Zones de risque orageux et tornadique (USA) | quotidien | Libre | Risque « enhanced » → report des interventions | Domaine public US | 200 |

## Observation terrestre — 7 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [NASA GIBS (WMTS)](https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/wmts.cgi?SERVICE=WMTS&REQUEST=GetCapabilities) | Imagerie satellite quotidienne (MODIS, VIIRS, HLS) | quotidien | Libre | Couverture nuageuse > 80 % → acquisition inutile | Domaine public US | 200 |
| 2 | [Earth Search STAC (AWS)](https://earth-search.aws.element84.com/v1/collections) | Catalogue STAC Sentinel-2 et Landsat sur AWS | quotidien | Libre | Nuages > 20 % → scène rejetée | CC BY 4.0 | 200 |
| 3 | [Microsoft Planetary Computer STAC](https://planetarycomputer.microsoft.com/api/stac/v1/collections) | Catalogue multi-capteurs (Sentinel, Landsat, climat) | quotidien | Libre | NDVI < seuil → stress végétal | Licence par collection | 200 |
| 4 | [USGS Landsat STAC](https://landsatlook.usgs.gov/stac-server/collections) | Scènes Landsat et métadonnées d'acquisition | 8 jours | Libre | Scène > 10 ans → ne pas conclure au présent | Domaine public US | 200 |
| 5 | [Copernicus Data Space OData](https://catalogue.dataspace.copernicus.eu/odata/v1/Products?$top=1) | Catalogue Sentinel-1/2/3/5P et produits dérivés | quotidien | Libre (compte pour télécharger) | Acquisition < 5 jours → imagerie récente | Copernicus, réutilisation libre | 200 |
| 6 | [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/api/area/csv/DEMO/VIIRS_SNPP_NRT/world/1) | Détections de foyers actifs par satellite | 3 h | Clé gratuite | Foyer > 48 h → feu actif à confirmer | Domaine public US | clé (400) |
| 7 | [OpenAerialMap](https://api.openaerialmap.org/meta?limit=1) | Imagerie aérienne et drone partagée par la communauté | continu | Libre | Résolution > 1 m → insuffisant pour du cadastre | CC BY 4.0 | 200 |

## Énergie et réseaux — 7 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [Carbon Intensity UK](https://api.carbonintensity.org.uk/intensity) | Intensité carbone du mix électrique britannique | 30 min | Libre | Intensité > 300 g/kWh → décaler la charge | CC BY 4.0 | 200 |
| 2 | [NESO Open Data](https://api.neso.energy/api/3/action/package_search?rows=1) | Demande, production et marges du réseau britannique | 30 min | Libre | Marge < 5 % → risque de tension | CC BY 4.0 | 200 |
| 3 | [Energi Data Service (DK)](https://api.energidataservice.dk/dataset/Elspotprices?limit=1) | Prix spot et production par filière au Danemark | 5 min | Libre | Prix < 0 → opportunité de stockage | CC BY 4.0 | 200 |
| 4 | [ENTSO-E Transparency](https://transparency.entsoe.eu/api?securityToken=DEMO&documentType=A44&in_Domain=10YFR-RTE------C&out_Domain=10YFR-RTE------C&periodStart=202611010000&periodEnd=202611020000) | Flux transfrontaliers, prix et disponibilités européennes | 1 h | Clé gratuite | Prix négatif → arbitrage | ENTSO-E ToS | clé (403) |
| 5 | [Electricity Maps](https://api.electricitymap.org/v3/carbon-intensity/latest?zone=FR) | Intensité carbone et mix électrique par zone | 5 min | Clé gratuite | Intensité > seuil → repli sur production locale | ODbL / ToS | clé (401) |
| 6 | [EIA Open Data](https://api.eia.gov/v2/electricity/rto/region-data/data/?frequency=hourly&data[0]=value&facets[respondent][]=CISO&api_key=DEMO) | Demande et production électrique américaines | 1 h | Clé gratuite | Demande > pointe historique → alerte réseau | Domaine public US | clé (403) |
| 7 | [ERCOT Dashboard](https://www.ercot.com/api/1/services/read/dashboards/system-wide-prices) | Prix et charge du réseau texan en quasi temps réel | 5 min | Libre | Prix > seuil → tension d'approvisionnement | ERCOT, termes publics | 200 |

## Immobilier et projets — 5 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [UK Land Registry SPARQL](https://landregistry.data.gov.uk/landregistry/query) | Transactions immobilières anglaises et galloises | mensuel | Libre | Prix > 2 × médiane locale → anomalie | OGL | POST (415) |
| 2 | [NYC DOB Permits](https://data.cityofnewyork.us/resource/ipu4-2q9a.json?$limit=1) | Permis de construire et démolir de New York | quotidien | Libre | Permis déposé < 30 j → projet en amont | NYC Open Data | 200 |
| 3 | [Chicago Building Permits](https://data.cityofchicago.org/resource/ydr8-5enu.json?$limit=1) | Permis de construire de Chicago avec coût déclaré | quotidien | Libre | Coût > 1 M$ → projet majeur à suivre | City of Chicago Open Data | 200 |
| 4 | [Austin Building Permits](https://data.austintexas.gov/resource/3syk-w9eu.json?$limit=1) | Permis et inspections de Austin (Texas) | quotidien | Libre | Permis annulé → retiré du pipeline | Austin Open Data | 200 |
| 5 | [Inside Airbnb](https://insideairbnb.com/get-the-data/) | Annonces de location courte durée, par ville | trimestriel | Libre | Densité locative > seuil → tension logement | CC BY 4.0 selon ville | 200 |

## Emploi et compétences — 8 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [Adzuna](https://api.adzuna.com/v1/api/jobs/fr/search/1?app_id=demo&app_key=demo&results_per_page=1) | Offres d'emploi agrégées par pays et métier | quotidien | Clé gratuite | Offres > 3 × médiane → pénurie de main-d'œuvre | Adzuna ToS | clé (401) |
| 2 | [USAJOBS](https://data.usajobs.gov/api/search?ResultsPerPage=1) | Postes ouverts dans l'administration américaine | quotidien | Clé gratuite | Poste ouvert < 7 j → candidature urgente | Domaine public US | clé (401) |
| 3 | [France Travail](https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search?range=0-1) | Offres d'emploi françaises et critères | quotidien | Clé gratuite | Offre sans salaire → donnée incomplète | Licence Ouverte 2.0 | clé (401) |
| 4 | [ESCO API](https://ec.europa.eu/esco/api/search?text=welder&language=en) | Référentiel européen des métiers et compétences | statique | Libre | Compétence absente du référentiel → non couverte | CC BY 4.0 | 200 |
| 5 | [Arbeitnow](https://www.arbeitnow.com/api/job-board-api) | Offres d'emploi, majoritairement en Allemagne | quotidien | Libre | Remote = true → bassin de recrutement élargi | Arbeitnow ToS | 200 |
| 6 | [RemoteOK](https://remoteok.com/api) | Offres télétravail mondiales avec salaires | quotidien | Libre | Salaire absent → exclu du calcul | RemoteOK ToS | 200 |
| 7 | [Jobicy](https://jobicy.com/api/v2/remote-jobs?count=1) | Offres remote par région et industrie | quotidien | Libre | Région hors zone → filtrée | Jobicy ToS | 200 |
| 8 | [Himalayas](https://himalayas.app/jobs/api?limit=1) | Offres remote avec fuseaux et fourchettes salariales | quotidien | Libre | Fuseau incompatible → exclu | Himalayas ToS | 200 |

## Commerce et production — 6 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [Open Food Facts](https://world.openfoodfacts.org/api/v2/product/737628064502.json) | Produits alimentaires, ingrédients, pays de vente | continu | Libre | Nutri-Score absent → donnée incomplète | ODbL | 200 |
| 2 | [Open Prices](https://prices.openfoodfacts.org/api/v1/prices?limit=1) | Prix relevés en magasin, par produit et lieu | continu | Libre | Prix > 2 × médiane → enquête prix | ODbL | 200 |
| 3 | [UN Comtrade (aperçu)](https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=842&period=2023&cmdCode=85&flowCode=X) | Commerce international par pays et produit | mensuel | Libre (aperçu) | Part > 50 % d'un fournisseur → dépendance | UN Comtrade ToS | 200 |
| 4 | [EU TED](https://api.ted.europa.eu/v3/notices/search) | Appels d'offres européens, acheteurs et montants | quotidien | Libre | Appel d'offres < 15 j → urgence | EU Open Data | POST (400) |
| 5 | [NSF Awards](https://api.nsf.gov/services/v1/awards.json?keyword=robot&printFields=id,title&rpp=1) | Projets de recherche financés aux États-Unis | quotidien | Libre | Bourse > 1 M$ → acteur clé | Domaine public US | 200 |
| 6 | [USAspending](https://api.usaspending.gov/api/v2/references/toptier_agencies/?limit=1) | Dépenses fédérales par agence et bénéficiaire | quotidien | Libre | Attribution > seuil → analyse concurrentielle | Domaine public US | 200 |

## Économie et échanges — 10 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [World Bank API](https://api.worldbank.org/v2/country/FRA/indicator/NY.GDP.MKTP.CD?format=json&per_page=1) | Indicateurs de développement par pays et année | annuel | Libre | Révision > 5 % → prudence sur la série | CC BY 4.0 | 200 |
| 2 | [IMF DataMapper](https://www.imf.org/external/datamapper/api/v1/NGDPD) | Prévisions macroéconomiques du FMI | trimestriel | Libre | Écart FMI / Banque mondiale > 2 % → divergence | IMF ToS | 200 |
| 3 | [Eurostat](https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nama_10_gdp?geo=FR&na_item=B1GQ&unit=CP_MEUR&time=2023) | Comptes nationaux et indicateurs européens | trimestriel | Libre | Croissance < 0 → récession | CC BY 4.0 | 200 |
| 4 | [OECD SDMX](https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,4.1/......?startPeriod=2024-01&dimension_at_observation=AllDimensions&format=jsondata) | Indicateurs conjoncturels et sociaux de l'OCDE | mensuel | Libre | CLI < 100 → ralentissement | OECD ToS | filtré (403) |
| 5 | [ECB Data Portal](https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?format=csvdata&lastNObservations=1) | Taux de change, taux d'intérêt et masse monétaire | quotidien | Libre | Variation > 2 % → couverture de change | ECB ToS | 200 |
| 6 | [BIS Statistics](https://stats.bis.org/api/v1/data/WS_LONG_CPI/M..?format=jsondata&lastNObservations=1) | Crédit, taux et prix immobiliers internationaux | mensuel | Libre | Inflation > 10 % → indexation des contrats | BIS ToS | en ligne (406) |
| 7 | [FRED](https://api.stlouisfed.org/fred/series/observations?series_id=GDP&api_key=DEMO&file_type=json&limit=1) | Séries économiques américaines et mondiales | quotidien | Clé gratuite | Inversion de courbe → signal avancé | FRED ToS | clé (400) |
| 8 | [Frankfurter](https://api.frankfurter.app/latest?from=EUR&to=USD) | Taux de change issus de la BCE | quotidien | Libre | Variation > 1 % → réévaluation | Données BCE | 200 |
| 9 | [Binance Public](https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT) | Prix et volumes crypto en temps réel | 1 s | Libre (zone) | Variation > 5 % → alerte | Binance ToS | zone (451) |
| 10 | [CoinGecko](https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd) | Prix et capitalisations crypto multi-plateformes | 1 min | Libre (quota) | Volume anormal → manipulation possible | CoinGecko ToS | 200 |

## Événements et contraintes — 6 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [GDELT DOC 2.0](https://api.gdeltproject.org/api/v2/doc/doc?query=port&mode=artlist&maxrecords=1&format=json) | Actualités mondiales géolocalisées et tonalité | 15 min | Libre | Tonalité < -5 → escalade à surveiller | GDELT ToS | quota (429) |
| 2 | [Wikidata SPARQL](https://query.wikidata.org/sparql?query=SELECT%20%3Fitem%20WHERE%20%7B%20%3Fitem%20wdt%3AP31%20wd%3AQ515%20%7D%20LIMIT%201&format=json) | Entités, relations et coordonnées du graphe ouvert | continu | Libre (User-Agent) | Entité sans coordonnée → exclue de la carte | CC0 | 200 |
| 3 | [Wikipedia API](https://en.wikipedia.org/w/api.php?action=query&list=recentchanges&rclimit=1&format=json) | Modifications récentes, pages et événements | continu | Libre | Forte édition sur une page → événement en cours | CC BY-SA 4.0 | 200 |
| 4 | [OSM Notes](https://api.openstreetmap.org/api/0.6/notes.json?bbox=2.2,48.8,2.4,48.9) | Signalements cartographiques non résolus | continu | Libre | Note non résolue > 30 j → donnée douteuse | ODbL | 200 |
| 5 | [Ticketmaster Discovery](https://app.ticketmaster.com/discovery/v2/events.json?apikey=DEMO&size=1) | Événements publics, salles et affluence attendue | continu | Clé gratuite | Événement < 48 h → affluence à anticiper | Ticketmaster ToS | clé (401) |
| 6 | [OpenAgenda (via OpenDataSoft)](https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/records?limit=1) | Agenda d'événements publics géolocalisés (France) | continu | Libre | Événement dans la zone → contrainte de circulation | Licence Ouverte 2.0 | 200 |

## Missions et résultats — 4 sources

| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| 1 | [Humanitarian Data Exchange](https://data.humdata.org/api/3/action/package_search?rows=1) | Jeux de données humanitaires par pays et crise | continu | Libre | Dataset > 2 ans → obsolète | HDX ToS | 200 |
| 2 | [IATI Datastore](https://api.iatistandard.org/datastore/activity/select?q=*:*&rows=1&wt=json) | Activités d'aide au développement, budgets et lieux | quotidien | Clé gratuite | Engagement sans dépense → blocage | CC BY 4.0 | clé (401) |
| 3 | [UNHCR Population](https://api.unhcr.org/population/v1/population/?limit=1) | Populations réfugiées et déplacées par pays | annuel | Libre | Hausse > 20 % → crise à documenter | UNHCR ToS | 200 |
| 4 | [WHO Global Health Observatory](https://ghoapi.azureedge.net/api/Indicator?$top=1) | Indicateurs sanitaires mondiaux par pays | annuel | Libre | Indicateur > seuil OMS → alerte sanitaire | WHO, données ouvertes | 200 |

## Socles de découverte — cinq catalogueurs qui valent mille jeux locaux

| Socle | Endpoint | Accès | Ce qu'il apporte |
|---|---|---|---|
| **Socrata Discovery** | [https://api.us.socrata.com/api/catalog/v1?limit=1](https://api.us.socrata.com/api/catalog/v1?limit=1) | Libre | Catalogue de milliers de jeux open data municipaux (permis, parking, 311). |
| **CKAN Demo** | [https://demo.ckan.org/api/3/action/package_search?rows=1](https://demo.ckan.org/api/3/action/package_search?rows=1) | Libre | Catalogue CKAN générique, même API que data.gouv.fr. |
| **OpenDataSoft Explore** | [https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets?limit=1](https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets?limit=1) | Libre | Catalogue ODS (collectivités, transport, énergie). |
| **data.gouv.fr** | [https://www.data.gouv.fr/api/1/datasets/?page_size=1](https://www.data.gouv.fr/api/1/datasets/?page_size=1) | Libre | Catalogue national français, souvent la source amont des couches locales. |
| **HDX (catalogue)** | [https://data.humdata.org/api/3/action/package_search?rows=1](https://data.humdata.org/api/3/action/package_search?rows=1) | Libre | Portail humanitaire : frontières, crises, infrastructures. |

## Ce que ce catalogue ne prouve pas

- **Les droits ne sont pas qualifiés usage par usage.** Une licence affichée ne couvre ni le cache, ni la redistribution, ni l'entraînement. Les mentions « à qualifier » du dossier ATLAS restent la règle : chaque source doit être revue pour consultation, cache, affichage, enrichissement, redistribution et usage commercial.
- **La fraîcheur n'est pas mesurée.** Un 200 peut renvoyer un jeu d'il y a trois ans. Les rythmes indiqués sont ceux annoncés par le producteur, pas ceux observés.
- **La qualité géométrique n'est pas vérifiée.** Un GeoJSON peut être vide, décalé ou en projection inattendue.
- **Les quotas ne sont pas testés.** Plusieurs sources gratuites plafonnent par IP ou par jour ; la charge réelle de Sextant les fera basculer en erreur 429.
- **Quelques endpoints ont échoué pour des raisons réseau** (Overpass en 502, NREL injoignable depuis ce nuage). Ils restent au catalogue comme cibles à re-tester depuis un autre réseau, pas comme sources validées.

## Doublons assumés avec `DATA_SOURCES.md`

Sextant couvre déjà OpenStreetMap, NASA GIBS, USGS, GDELT, OpenSky, adsb.lol et plusieurs flux GBFS. Ils sont conservés ici comme **variantes ou points de recoupement** (une seconde source ADS-B, un second géocodeur, une seconde série sismique) ; ce ne sont pas des ajouts nets au produit. Le reste du catalogue n'apparaît pas dans le registre existant.

## Passage au registre Sextant

Le dépôt pousse déjà vers un `PipelineDef` déclaratif plutôt qu'un module par source. Ce catalogue est écrit pour cela : chaque entrée tient dans une fiche `source_id`, `family`, `endpoint`, `cadence`, `geometry`, `auth`, `license`, `logic_rule`. Trois étapes suffisent pour l'injecter :

1. **Choisir 12 entrées** parmi les ensembles ci-dessus et les déclarer comme `SourceCard` avec leur licence et leur attribution.
2. **Écrire une règle par source** dans le format `logic_rule` (seuil, proximité, appartenance, fraîcheur, cohérence), puis la tester sur une emprise réelle.
3. **Mesurer le taux de réponse sur 7 jours** avant d'étendre : une source qui dépasse 5 % d'échecs ou 1 % de géométries invalides sort du socle.

---

*Catalogue généré le 1er décembre 2026. 113 sources, 16 familles, 5 socles de découverte. Sonde HTTP unique par endpoint, sans authentification. Les données restent la propriété de leurs producteurs ; les licences indiquées sont celles publiées à cette date.*
