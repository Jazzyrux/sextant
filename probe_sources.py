#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Catalogue de sources live plotables pour un projet type Sextant.
Chaque entrée: id, famille, nom, url, methode, acces, rythme, geometrie,
ce qu'on trace, regle logique, droits.
"""
import json, ssl, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

UA = "Sextant-source-catalogue/1.0 (research; contact: jules.riva@gmail.com)"
CTX = ssl.create_default_context(); CTX.check_hostname = False; CTX.verify_mode = ssl.CERT_NONE
G, B, E, C = "Géographie de référence", "Bâtiments et parcelles", "Entreprises et établissements", "Capacités et disponibilités"
M, MA, AV = "Mobilité terrestre", "Maritime et ports", "Aviation et logistique"
W, O, EN = "Météo et aléas", "Observation terrestre", "Énergie et réseaux"
IM, EM, CO = "Immobilier et projets", "Emploi et compétences", "Commerce et production"
EC, EV, MI = "Économie et échanges", "Événements et contraintes", "Missions et résultats"

S = [
# ---------- 1. Géographie de référence ----------
("nominatim",G,"OpenStreetMap Nominatim","https://nominatim.openstreetmap.org/search?q=Paris&format=json&limit=1","GET","Libre","temps réel","points","Géocodage d'un lieu, d'une adresse ou d'un nom","Score de correspondance < 0,6 → revue humaine","ODbL"),
("photon",G,"Photon (Komoot)","https://photon.komoot.io/api/?q=Berlin&limit=1","GET","Libre","temps réel","points","Géocodage flou, tolérant aux fautes","Aucun résultat → repli Nominatim","ODbL"),
("overpass",G,"Overpass API (OSM)","https://overpass-api.de/api/interpreter?data=%5Bout%3Ajson%5D%3Bnode%2850.7%2C7.1%2C50.8%2C7.2%29%3Bout%201%3B","GET","Libre","temps réel","points, lignes, polygones","Objets OSM par tags dans une emprise (quais, bornes, POI)","Densité d'objets > seuil → zone équipée","ODbL"),
("openelevation",G,"Open-Elevation","https://api.open-elevation.com/api/v1/lookup?locations=41.161758,-8.583933","GET","Libre","statique","points (altitude)","Altitude d'un point, profil de terrain","Altitude > seuil → contrainte d'accès","Données SRTM, domaine public"),
("opentopodata",G,"OpenTopoData","https://api.opentopodata.org/v1/srtm30m?locations=47.01,10.2","GET","Libre","statique","points (altitude)","Altitude et pente sur plusieurs jeux","Pente calculée > 15 % → véhicule inadapté","SRTM, domaine public"),
("geogouv",G,"geo.api.gouv.fr","https://geo.api.gouv.fr/communes?nom=Paris&fields=nom,code,centre&format=json","GET","Libre","statique","polygones, centroïdes","Communes, départements, régions françaises","Commune sans centroïde → exclue du calcul","Licence Ouverte 2.0"),
("adresse",G,"Base Adresse Nationale","https://api-adresse.data.gouv.fr/search/?q=8+bd+du+port&limit=1","GET","Libre","statique","points","Adresses géocodées et bâtiments (BAN)","Score < 0,6 → adresse à revérifier","Licence Ouverte 2.0"),
("overture",G,"Overture Maps (S3, PMTiles)","https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&max-keys=1","GET","Libre","mensuel","points, polygones","Bâtiments, lieux, routes, limites mondiales","Bâtiment absent d'Overture → compléter par OSM","ODbL / CDLA"),
# ---------- 2. Bâtiments et parcelles ----------
("geopf",B,"IGN Géoplateforme WFS","https://data.geopf.fr/wfs/ows?SERVICE=WFS&REQUEST=GetCapabilities","GET","Libre","mensuel","polygones","Parcelles cadastrales, bâti, courbes de niveau (France)","Surface bâtie / parcelle > seuil → densification","Licence Ouverte 2.0"),
("pluto",B,"NYC PLUTO","https://data.cityofnewyork.us/resource/64uk-42ks.json?$limit=1","GET","Libre","trimestriel","polygones","Emprise, usage, hauteur et zonage des parcelles de New York","Usage réel ≠ zonage → incohérence à instruire","NYC Open Data"),
("msbuildings",B,"Microsoft Building Footprints","https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv","GET","Libre","annuel","polygones","Emprises de bâtiments mondiales (index de tuiles)","Emprise > seuil → site industriel candidat","CDLA Permissive 2.0"),
("openbuildings",B,"Google Open Buildings","https://openbuildings-public-dot-gweb-research.uw.r.appspot.com/public/tiles.geojson","GET","Libre","annuel","polygones","Bâtiments détectés par satellite (Afrique, Asie du Sud, Amérique latine)","Confiance < 0,7 → ne pas compter dans un total","CC BY 4.0 / ODbL"),
# ---------- 3. Entreprises et établissements ----------
("recherche-entreprises",E,"recherche-entreprises.api.gouv.fr","https://recherche-entreprises.api.gouv.fr/search?q=carrefour&per_page=1","GET","Libre","quotidien","points (siège, établissements)","Entreprises françaises, état, effectif, adresses","Établissement cessé → retiré de la carte","Licence Ouverte 2.0"),
("sirene",E,"INSEE Sirene","https://api.insee.fr/api-sirene/3.11/siret?q=entrepriseUniteLegale:552100554","GET","Clé gratuite","quotidien","points","Répertoire officiel des entreprises et établissements","Établissement fermé → contrepartie à requalifier","Licence Ouverte 2.0"),
("gleif",E,"GLEIF LEI","https://api.gleif.org/api/v1/lei-records?page%5Bsize%5D=1","GET","Libre","quotidien","points (adresses)","Identifiants LEI, statut, adresses des entités juridiques","LEI expiré → contrepartie non conforme","CC0 1.0"),
("sec",E,"SEC EDGAR Submissions","https://data.sec.gov/submissions/CIK0000320193.json","GET","Libre (User-Agent)","quotidien","séries, points","Dépôts réglementaires des sociétés cotées américaines","Dépôt 8-K < 7 jours → événement à suivre","Domaine public US"),
("opencorporates",E,"OpenCorporates","https://api.opencorporates.com/v0.4/companies/search?q=test&per_page=1","GET","Clé gratuite","mensuel","points","Registre d'entreprises multi-pays et dirigeants","Société radiée → risque de contrepartie","ODbL (API sous conditions)"),
# ---------- 4. Capacités et disponibilités ----------
("ocm",C,"Open Charge Map","https://api.openchargemap.io/v3/poi/?output=json&maxresults=1","GET","Clé gratuite","temps réel","points","Bornes de recharge électrique, connecteurs, statut","Borne hors service → exclue du calcul de trajet","CC BY-SA 4.0"),
("nrel",C,"NREL Alternative Fuel Stations","https://developer.nrel.gov/api/alt-fuel-stations/v1.json?api_key=DEMO_KEY&limit=1","GET","Clé gratuite","quotidien","points","Stations carburants alternatifs et bornes (USA)","Connecteur absent → trajet impossible","Domaine public US"),
("citybikes",C,"CityBikes","https://api.citybik.es/v2/networks","GET","Libre","temps réel","points","Réseaux de vélos en libre-service et stations","Vélos disponibles = 0 → station saturée","CC BY 4.0 / ODbL selon opérateur"),
("gbfs",C,"GBFS (MobilityData)","https://raw.githubusercontent.com/MobilityData/gbfs/master/systems.csv","GET","Libre","temps réel","points","Index mondial des flux GBFS (vélos, trottinettes)","Dock vide → rééquilibrage à planifier","CC BY 4.0"),
("parkendd",C,"ParkenDD","https://api.parkendd.de/","GET","Libre","temps réel","points","Occupation des parkings de plusieurs villes européennes","Occupation > 90 % → tarification ou délestage","Données ouvertes par ville"),
# ---------- 5. Mobilité terrestre ----------
("tomtom",M,"TomTom Traffic Flow","https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json?point=52.4,4.9&key=DEMO","GET","Clé payante","temps réel","lignes","Vitesse réelle et référence sur le réseau routier","Vitesse < 50 % de la référence → congestion","TomTom ToS"),
("here",M,"HERE Traffic","https://data.traffic.hereapi.com/v7/flow?in=bbox:13.3,52.4,13.5,52.6&apiKey=DEMO","GET","Clé payante","temps réel","lignes","Flux, fermetures et incidents routiers","Fermeture signalée → reroutage","HERE ToS"),
("osrm",M,"OSRM (démo publique)","https://router.project-osrm.org/route/v1/driving/13.388,52.517;13.397,52.529?overview=false","GET","Libre","temps réel","lignes","Itinéraires, durées et distances routières","Durée > 1,3 × médiane → itinéraire dégradé","Logiciel BSD, données ODbL"),
("autobahn",M,"Autobahn App API","https://verkehr.autobahn.de/o/autobahn/","GET","Libre","temps réel","lignes, points","Chantiers, fermetures, webcams et alertes du réseau allemand","Chantier > 30 jours → contrainte planifiée","DL-DE-BY 2.0"),
("tfl",M,"TfL Unified API","https://api.tfl.gov.uk/Line/Mode/tube/Status","GET","Libre","temps réel","lignes, points","État des lignes, perturbations et arrêts de Londres","Ligne suspendue → repli bus","TfL Open Data"),
("bart",M,"BART API","https://api.bart.gov/api/etd.aspx?cmd=etd&orig=ALL&key=MW9S-E7SL-26DU-VV8V&json=y","GET","Libre (clé démo)","temps réel","points, lignes","Départs en temps réel du métro de San Francisco","Retard > 10 min → alerte","BART, termes ouverts"),
("entur",M,"Entur JourneyPlanner","https://api.entur.io/journey-planner/v3/graphql?query=%7B__typename%7D","GET","Libre (client id, POST)","temps réel","points, lignes","Horaires et perturbations des transports norvégiens","Correspondance < 5 min → risque de rupture","CC BY 4.0 / NLOD"),
("navitia",M,"Navitia","https://api.navitia.io/v1/coverage/fr-idf/stop_areas?count=1","GET","Clé gratuite","temps réel","points, lignes","Réseaux de transport, arrêts et itinéraires (France et monde)","Perturbation active → itinéraire de repli","ODbL"),
# ---------- 6. Maritime et ports ----------
("noaa-coops",MA,"NOAA CO-OPS","https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions","GET","Libre","6 min","points, séries","Marées, courants et niveaux d'eau des stations américaines","Marée > seuil → fenêtre de manœuvre","Domaine public US"),
("ndbc",MA,"NOAA NDBC (bouées)","https://www.ndbc.noaa.gov/data/realtime2/46001.txt","GET","Libre","10 min","points, séries","Houle, vent et température mesurés en mer","Houle > 2 m → sortie déconseillée","Domaine public US"),
("emodnet-bathy",MA,"EMODnet Bathymétrie (WMS)","https://ows.emodnet-bathymetry.eu/wms?SERVICE=WMS&REQUEST=GetCapabilities","GET","Libre","statique","raster","Profondeur et relief sous-marin européen","Profondeur < tirant d'eau → zone interdite","CC BY 4.0"),
("emodnet-ha",MA,"EMODnet Human Activities (WFS)","https://ows.emodnet-humanactivities.eu/wfs?SERVICE=WFS&REQUEST=GetCapabilities","GET","Libre","annuel","polygones, points","Câbles, parcs éoliens, dragages, installations portuaires","Câble ou parc éolien → restriction de mouillage","CC BY 4.0"),
("gfw",MA,"Global Fishing Watch","https://gateway.api.globalfishingwatch.org/v3/vessels/search?query=test&limit=1","GET","Clé gratuite","temps réel","points","Navires de pêche et positions AIS publiées","AIS éteint > 6 h → comportement suspect","CC BY-NC 4.0"),
("unlocode",MA,"UN/LOCODE (CSV)","https://raw.githubusercontent.com/datasets/un-locode/main/data/code-list.csv","GET","Libre","semestriel","points","Codes de ports et lieux de commerce mondiaux","Port sans code → jointure impossible","UNECE, données ouvertes"),
# ---------- 7. Aviation et logistique ----------
("opensky",AV,"OpenSky Network","https://opensky-network.org/api/states/all?lamin=45&lomin=5&lamax=48&lomax=10","GET","Libre (compte pour quota)","10 s","points","Positions d'aéronefs, altitude, vitesse, cap","Altitude 0 + vitesse 0 → appareil au sol","Recherche non commerciale"),
("adsblol",AV,"adsb.lol","https://api.adsb.lol/v2/lat/48/lon/2/dist/50","GET","Libre","1 s","points","Positions ADS-B brutes autour d'un point","Pas de position depuis 60 s → perte de contact","ODbL"),
("adsbfi",AV,"adsb.fi","https://opendata.adsb.fi/api/v2/lat/48/lon/2/dist/50","GET","Libre","1 s","points","Second réseau ADS-B, utile en recoupement","Réception < 50 % → trou de couverture","ODbL"),
("faa-nas",AV,"FAA NAS Status","https://nasstatus.faa.gov/api/airport-status-information","GET","Libre (accès filtré)","5 min","points","Retards, ground stops et fermetures d'aéroports américains","Ground stop actif → déroutement","Domaine public US"),
("metar",AV,"Aviation Weather METAR","https://aviationweather.gov/api/data/metar?ids=KJFK&format=json","GET","Libre","20 min","points, séries","Observations météo aéronautiques (vent, visibilité, nuages)","Visibilité < 1 500 m → conditions IFR","Domaine public US"),
("ourairports",AV,"OurAirports","https://davidmegginson.github.io/ourairports-data/airports.csv","GET","Libre","quotidien","points","Aéroports, pistes, fréquence et type d'exploitation","Piste < 1 200 m → avion incompatible","Domaine public"),
("openflights",AV,"OpenFlights routes","https://raw.githubusercontent.com/jpatokal/openflights/master/data/routes.dat","GET","Libre","annuel","lignes","Routes aériennes déclarées entre aéroports","Route sans exploitation → capacité théorique","ODbL"),
# ---------- 8. Météo et aléas ----------
("openmeteo",W,"Open-Meteo Forecast","https://api.open-meteo.com/v1/forecast?latitude=52.52&longitude=13.41&current=temperature_2m,wind_speed_10m","GET","Libre","horaire","séries, points","Prévision et observation météo mondiales","Vent > 15 m/s → opération suspendue","CC BY 4.0"),
("openmeteo-air",W,"Open-Meteo Air Quality","https://air-quality-api.open-meteo.com/v1/air-quality?latitude=48.85&longitude=2.35&current=pm2_5","GET","Libre","horaire","séries, points","Qualité de l'air (PM2,5, PM10, ozone)","PM2,5 > 25 µg/m³ → activité extérieure réduite","CC BY 4.0"),
("openmeteo-marine",W,"Open-Meteo Marine","https://marine-api.open-meteo.com/v1/marine?latitude=43.3&longitude=5.4&current=wave_height","GET","Libre","horaire","séries, points","Houle, température de mer et courants","Hauteur de vague > 1,5 m → sortie annulée","CC BY 4.0"),
("openmeteo-flood",W,"Open-Meteo Flood","https://flood-api.open-meteo.com/v1/flood?latitude=48.85&longitude=2.35&daily=river_discharge","GET","Libre","quotidien","séries, points","Débit fluvial prévu par bassin","Débit > percentile 90 → risque d'inondation","CC BY 4.0"),
("nws",W,"NWS alerts","https://api.weather.gov/alerts/active?area=CA","GET","Libre (User-Agent)","1 min","polygones","Alertes météo actives et zones concernées","Alerte active ∩ zone → contrainte","Domaine public US"),
("metno",W,"MET Norway Locationforecast","https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=59.9&lon=10.7","GET","Libre (User-Agent)","horaire","séries, points","Prévision horaire mondiale (modèle norvégien)","Précipitations > 10 mm/h → chantier arrêté","CC BY 4.0 / NLOD"),
("brightsky",W,"Bright Sky (DWD)","https://api.brightsky.dev/current_weather?lat=52.52&lon=13.4","GET","Libre","1 h","points, séries","Observation météo allemande et prévision","Rafales > 25 m/s → grue à l'arrêt","CC BY 4.0"),
("rainviewer",W,"RainViewer","https://api.rainviewer.com/public/weather-maps.json","GET","Libre","10 min","raster","Tuiles radar de précipitations mondiales","Intensité radar > seuil → alerte locale","RainViewer ToS"),
("iem",W,"Iowa Environmental Mesonet","https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=KDSM&data=tmpf&year1=2026&month1=12&day1=1&year2=2026&month2=12&day2=1&tz=UTC&format=onlycomma&latlon=no","GET","Libre","5 min","séries","Observations horaires de stations météo mondiales","Température < -10 °C → protection des réseaux","IEM, termes ouverts"),
("gdacs",W,"GDACS","https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?fromDate=2026-11-01&toDate=2026-12-01&alertlevel=Orange;Red","GET","Libre","15 min","points, polygones","Alertes mondiales (séismes, cyclones, inondations, feux)","Alerte rouge → activation cellule de crise","GDACS / Union européenne"),
("eonet",W,"NASA EONET","https://eonet.gsfc.nasa.gov/api/v3/events?limit=1","GET","Libre","quotidien","points, polygones","Événements naturels en cours suivis par la NASA","Événement clos → retiré de la carte","Domaine public US"),
("usgs-quake",W,"USGS Earthquakes","https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson","GET","Libre","1 min","points","Séismes mondiaux, magnitude, profondeur","Magnitude > 5 → inspection des infrastructures","Domaine public US"),
("emsc",W,"EMSC Seismic Portal","https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=1","GET","Libre","1 min","points","Séismes européens et mondiaux, mécanismes au foyer","Profondeur < 10 km → risque de surface","CC BY 4.0"),
("fema",W,"FEMA OpenFEMA","https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries?$top=1","GET","Libre","quotidien","polygones","Déclarations de catastrophe et comtés éligibles (USA)","Déclaration active → éligibilité aux aides","Domaine public US"),
("nasa-power",W,"NASA POWER","https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M&community=RE&longitude=2.35&latitude=48.85&start=20261101&end=20261130&format=JSON","GET","Libre","quotidien","séries, points","Climat et ensoleillement historiques par point","Gisement solaire < seuil → site non rentable","Domaine public US"),
("usgs-water",W,"USGS Water Services","https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060&period=P1D","GET","Libre","15 min","séries, points","Débit et hauteur d'eau des rivières américaines","Débit > seuil d'alerte → restriction de prélèvement","Domaine public US"),
("noaa-spc",W,"NOAA Storm Prediction Center","https://www.spc.noaa.gov/products/outlook/day1otlk_cat.nolyr.geojson","GET","Libre","quotidien","polygones","Zones de risque orageux et tornadique (USA)","Risque « enhanced » → report des interventions","Domaine public US"),
# ---------- 9. Observation terrestre ----------
("gibs",O,"NASA GIBS (WMTS)","https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/wmts.cgi?SERVICE=WMTS&REQUEST=GetCapabilities","GET","Libre","quotidien","raster","Imagerie satellite quotidienne (MODIS, VIIRS, HLS)","Couverture nuageuse > 80 % → acquisition inutile","Domaine public US"),
("earthsearch",O,"Earth Search STAC (AWS)","https://earth-search.aws.element84.com/v1/collections","GET","Libre","quotidien","raster","Catalogue STAC Sentinel-2 et Landsat sur AWS","Nuages > 20 % → scène rejetée","CC BY 4.0"),
("planetary",O,"Microsoft Planetary Computer STAC","https://planetarycomputer.microsoft.com/api/stac/v1/collections","GET","Libre","quotidien","raster","Catalogue multi-capteurs (Sentinel, Landsat, climat)","NDVI < seuil → stress végétal","Licence par collection"),
("landsat",O,"USGS Landsat STAC","https://landsatlook.usgs.gov/stac-server/collections","GET","Libre","8 jours","raster","Scènes Landsat et métadonnées d'acquisition","Scène > 10 ans → ne pas conclure au présent","Domaine public US"),
("copernicus",O,"Copernicus Data Space OData","https://catalogue.dataspace.copernicus.eu/odata/v1/Products?$top=1","GET","Libre (compte pour télécharger)","quotidien","raster","Catalogue Sentinel-1/2/3/5P et produits dérivés","Acquisition < 5 jours → imagerie récente","Copernicus, réutilisation libre"),
("firms",O,"NASA FIRMS","https://firms.modaps.eosdis.nasa.gov/api/area/csv/DEMO/VIIRS_SNPP_NRT/world/1","GET","Clé gratuite","3 h","points","Détections de foyers actifs par satellite","Foyer > 48 h → feu actif à confirmer","Domaine public US"),
("openaerialmap",O,"OpenAerialMap","https://api.openaerialmap.org/meta?limit=1","GET","Libre","continu","raster","Imagerie aérienne et drone partagée par la communauté","Résolution > 1 m → insuffisant pour du cadastre","CC BY 4.0"),
# ---------- 10. Énergie et réseaux ----------
("carbonintensity",EN,"Carbon Intensity UK","https://api.carbonintensity.org.uk/intensity","GET","Libre","30 min","séries","Intensité carbone du mix électrique britannique","Intensité > 300 g/kWh → décaler la charge","CC BY 4.0"),
("neso",EN,"NESO Open Data","https://api.neso.energy/api/3/action/package_search?rows=1","GET","Libre","30 min","séries","Demande, production et marges du réseau britannique","Marge < 5 % → risque de tension","CC BY 4.0"),
("energidk",EN,"Energi Data Service (DK)","https://api.energidataservice.dk/dataset/Elspotprices?limit=1","GET","Libre","5 min","séries","Prix spot et production par filière au Danemark","Prix < 0 → opportunité de stockage","CC BY 4.0"),
("entsoe",EN,"ENTSO-E Transparency","https://transparency.entsoe.eu/api?securityToken=DEMO&documentType=A44&in_Domain=10YFR-RTE------C&out_Domain=10YFR-RTE------C&periodStart=202611010000&periodEnd=202611020000","GET","Clé gratuite","1 h","séries","Flux transfrontaliers, prix et disponibilités européennes","Prix négatif → arbitrage","ENTSO-E ToS"),
("electricitymaps",EN,"Electricity Maps","https://api.electricitymap.org/v3/carbon-intensity/latest?zone=FR","GET","Clé gratuite","5 min","séries","Intensité carbone et mix électrique par zone","Intensité > seuil → repli sur production locale","ODbL / ToS"),
("eia",EN,"EIA Open Data","https://api.eia.gov/v2/electricity/rto/region-data/data/?frequency=hourly&data[0]=value&facets[respondent][]=CISO&api_key=DEMO","GET","Clé gratuite","1 h","séries","Demande et production électrique américaines","Demande > pointe historique → alerte réseau","Domaine public US"),
("ercot",EN,"ERCOT Dashboard","https://www.ercot.com/api/1/services/read/dashboards/system-wide-prices","GET","Libre","5 min","séries","Prix et charge du réseau texan en quasi temps réel","Prix > seuil → tension d'approvisionnement","ERCOT, termes publics"),
# ---------- 11. Immobilier et projets ----------
("landregistry",IM,"UK Land Registry SPARQL","https://landregistry.data.gov.uk/landregistry/query","POST","Libre","mensuel","points","Transactions immobilières anglaises et galloises","Prix > 2 × médiane locale → anomalie","OGL"),
("nyc-permits",IM,"NYC DOB Permits","https://data.cityofnewyork.us/resource/ipu4-2q9a.json?$limit=1","GET","Libre","quotidien","points","Permis de construire et démolir de New York","Permis déposé < 30 j → projet en amont","NYC Open Data"),
("chicago-permits",IM,"Chicago Building Permits","https://data.cityofchicago.org/resource/ydr8-5enu.json?$limit=1","GET","Libre","quotidien","points","Permis de construire de Chicago avec coût déclaré","Coût > 1 M$ → projet majeur à suivre","City of Chicago Open Data"),
("austin-permits",IM,"Austin Building Permits","https://data.austintexas.gov/resource/3syk-w9eu.json?$limit=1","GET","Libre","quotidien","points","Permis et inspections de Austin (Texas)","Permis annulé → retiré du pipeline","Austin Open Data"),
("insideairbnb",IM,"Inside Airbnb","https://insideairbnb.com/get-the-data/","GET","Libre","trimestriel","points","Annonces de location courte durée, par ville","Densité locative > seuil → tension logement","CC BY 4.0 selon ville"),
# ---------- 12. Emploi et compétences ----------
("adzuna",EM,"Adzuna","https://api.adzuna.com/v1/api/jobs/fr/search/1?app_id=demo&app_key=demo&results_per_page=1","GET","Clé gratuite","quotidien","points","Offres d'emploi agrégées par pays et métier","Offres > 3 × médiane → pénurie de main-d'œuvre","Adzuna ToS"),
("usajobs",EM,"USAJOBS","https://data.usajobs.gov/api/search?ResultsPerPage=1","GET","Clé gratuite","quotidien","points","Postes ouverts dans l'administration américaine","Poste ouvert < 7 j → candidature urgente","Domaine public US"),
("francetravail",EM,"France Travail","https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search?range=0-1","GET","Clé gratuite","quotidien","points","Offres d'emploi françaises et critères","Offre sans salaire → donnée incomplète","Licence Ouverte 2.0"),
("esco",EM,"ESCO API","https://ec.europa.eu/esco/api/search?text=welder&language=en","GET","Libre","statique","graphe","Référentiel européen des métiers et compétences","Compétence absente du référentiel → non couverte","CC BY 4.0"),
("arbeitnow",EM,"Arbeitnow","https://www.arbeitnow.com/api/job-board-api","GET","Libre","quotidien","points","Offres d'emploi, majoritairement en Allemagne","Remote = true → bassin de recrutement élargi","Arbeitnow ToS"),
("remoteok",EM,"RemoteOK","https://remoteok.com/api","GET","Libre","quotidien","points","Offres télétravail mondiales avec salaires","Salaire absent → exclu du calcul","RemoteOK ToS"),
("jobicy",EM,"Jobicy","https://jobicy.com/api/v2/remote-jobs?count=1","GET","Libre","quotidien","points","Offres remote par région et industrie","Région hors zone → filtrée","Jobicy ToS"),
("himalayas",EM,"Himalayas","https://himalayas.app/jobs/api?limit=1","GET","Libre","quotidien","points","Offres remote avec fuseaux et fourchettes salariales","Fuseau incompatible → exclu","Himalayas ToS"),
# ---------- 13. Commerce et production ----------
("openfoodfacts",CO,"Open Food Facts","https://world.openfoodfacts.org/api/v2/product/737628064502.json","GET","Libre","continu","points (lieux de vente)","Produits alimentaires, ingrédients, pays de vente","Nutri-Score absent → donnée incomplète","ODbL"),
("openprices",CO,"Open Prices","https://prices.openfoodfacts.org/api/v1/prices?limit=1","GET","Libre","continu","points, séries","Prix relevés en magasin, par produit et lieu","Prix > 2 × médiane → enquête prix","ODbL"),
("comtrade",CO,"UN Comtrade (aperçu)","https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=842&period=2023&cmdCode=85&flowCode=X","GET","Libre (aperçu)","mensuel","séries","Commerce international par pays et produit","Part > 50 % d'un fournisseur → dépendance","UN Comtrade ToS"),
("ted",CO,"EU TED","https://api.ted.europa.eu/v3/notices/search","POST","Libre","quotidien","points","Appels d'offres européens, acheteurs et montants","Appel d'offres < 15 j → urgence","EU Open Data"),
("nsf",CO,"NSF Awards","https://api.nsf.gov/services/v1/awards.json?keyword=robot&printFields=id,title&rpp=1","GET","Libre","quotidien","points","Projets de recherche financés aux États-Unis","Bourse > 1 M$ → acteur clé","Domaine public US"),
("usaspending",CO,"USAspending","https://api.usaspending.gov/api/v2/references/toptier_agencies/?limit=1","GET","Libre","quotidien","séries","Dépenses fédérales par agence et bénéficiaire","Attribution > seuil → analyse concurrentielle","Domaine public US"),
# ---------- 14. Économie et échanges ----------
("worldbank",EC,"World Bank API","https://api.worldbank.org/v2/country/FRA/indicator/NY.GDP.MKTP.CD?format=json&per_page=1","GET","Libre","annuel","séries","Indicateurs de développement par pays et année","Révision > 5 % → prudence sur la série","CC BY 4.0"),
("imf",EC,"IMF DataMapper","https://www.imf.org/external/datamapper/api/v1/NGDPD","GET","Libre","trimestriel","séries","Prévisions macroéconomiques du FMI","Écart FMI / Banque mondiale > 2 % → divergence","IMF ToS"),
("eurostat",EC,"Eurostat","https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nama_10_gdp?geo=FR&na_item=B1GQ&unit=CP_MEUR&time=2023","GET","Libre","trimestriel","séries","Comptes nationaux et indicateurs européens","Croissance < 0 → récession","CC BY 4.0"),
("oecd",EC,"OECD SDMX","https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,4.1/......?startPeriod=2024-01&dimension_at_observation=AllDimensions&format=jsondata","GET","Libre","mensuel","séries","Indicateurs conjoncturels et sociaux de l'OCDE","CLI < 100 → ralentissement","OECD ToS"),
("ecb",EC,"ECB Data Portal","https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?format=csvdata&lastNObservations=1","GET","Libre","quotidien","séries","Taux de change, taux d'intérêt et masse monétaire","Variation > 2 % → couverture de change","ECB ToS"),
("bis",EC,"BIS Statistics","https://stats.bis.org/api/v1/data/WS_LONG_CPI/M..?format=jsondata&lastNObservations=1","GET","Libre","mensuel","séries","Crédit, taux et prix immobiliers internationaux","Inflation > 10 % → indexation des contrats","BIS ToS"),
("fred",EC,"FRED","https://api.stlouisfed.org/fred/series/observations?series_id=GDP&api_key=DEMO&file_type=json&limit=1","GET","Clé gratuite","quotidien","séries","Séries économiques américaines et mondiales","Inversion de courbe → signal avancé","FRED ToS"),
("frankfurter",EC,"Frankfurter","https://api.frankfurter.app/latest?from=EUR&to=USD","GET","Libre","quotidien","séries","Taux de change issus de la BCE","Variation > 1 % → réévaluation","Données BCE"),
("binance",EC,"Binance Public","https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT","GET","Libre (zone)","1 s","séries","Prix et volumes crypto en temps réel","Variation > 5 % → alerte","Binance ToS"),
("coingecko",EC,"CoinGecko","https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd","GET","Libre (quota)","1 min","séries","Prix et capitalisations crypto multi-plateformes","Volume anormal → manipulation possible","CoinGecko ToS"),
# ---------- 15. Événements et contraintes ----------
("gdelt",EV,"GDELT DOC 2.0","https://api.gdeltproject.org/api/v2/doc/doc?query=port&mode=artlist&maxrecords=1&format=json","GET","Libre","15 min","points","Actualités mondiales géolocalisées et tonalité","Tonalité < -5 → escalade à surveiller","GDELT ToS"),
("wikidata",EV,"Wikidata SPARQL","https://query.wikidata.org/sparql?query=SELECT%20%3Fitem%20WHERE%20%7B%20%3Fitem%20wdt%3AP31%20wd%3AQ515%20%7D%20LIMIT%201&format=json","GET","Libre (User-Agent)","continu","points, graphe","Entités, relations et coordonnées du graphe ouvert","Entité sans coordonnée → exclue de la carte","CC0"),
("wikipedia",EV,"Wikipedia API","https://en.wikipedia.org/w/api.php?action=query&list=recentchanges&rclimit=1&format=json","GET","Libre","continu","points","Modifications récentes, pages et événements","Forte édition sur une page → événement en cours","CC BY-SA 4.0"),
("osmnotes",EV,"OSM Notes","https://api.openstreetmap.org/api/0.6/notes.json?bbox=2.2,48.8,2.4,48.9","GET","Libre","continu","points","Signalements cartographiques non résolus","Note non résolue > 30 j → donnée douteuse","ODbL"),
("ticketmaster",EV,"Ticketmaster Discovery","https://app.ticketmaster.com/discovery/v2/events.json?apikey=DEMO&size=1","GET","Clé gratuite","continu","points","Événements publics, salles et affluence attendue","Événement < 48 h → affluence à anticiper","Ticketmaster ToS"),
("openagenda",EV,"OpenAgenda (via OpenDataSoft)","https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/records?limit=1","GET","Libre","continu","points","Agenda d'événements publics géolocalisés (France)","Événement dans la zone → contrainte de circulation","Licence Ouverte 2.0"),
# ---------- 16. Missions et résultats ----------
("hdx",MI,"Humanitarian Data Exchange","https://data.humdata.org/api/3/action/package_search?rows=1","GET","Libre","continu","points","Jeux de données humanitaires par pays et crise","Dataset > 2 ans → obsolète","HDX ToS"),
("iati",MI,"IATI Datastore","https://api.iatistandard.org/datastore/activity/select?q=*:*&rows=1&wt=json","GET","Clé gratuite","quotidien","points","Activités d'aide au développement, budgets et lieux","Engagement sans dépense → blocage","CC BY 4.0"),
("unhcr",MI,"UNHCR Population","https://api.unhcr.org/population/v1/population/?limit=1","GET","Libre","annuel","séries","Populations réfugiées et déplacées par pays","Hausse > 20 % → crise à documenter","UNHCR ToS"),
("who-gho",MI,"WHO Global Health Observatory","https://ghoapi.azureedge.net/api/Indicator?$top=1","GET","Libre","annuel","séries","Indicateurs sanitaires mondiaux par pays","Indicateur > seuil OMS → alerte sanitaire","WHO, données ouvertes"),
]

Socles = [
("socrata","Socrata Discovery","https://api.us.socrata.com/api/catalog/v1?limit=1","Libre","Catalogue de milliers de jeux open data municipaux (permis, parking, 311)."),
("ckan","CKAN Demo","https://demo.ckan.org/api/3/action/package_search?rows=1","Libre","Catalogue CKAN générique, même API que data.gouv.fr."),
("ods","OpenDataSoft Explore","https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets?limit=1","Libre","Catalogue ODS (collectivités, transport, énergie)."),
("datagouv","data.gouv.fr","https://www.data.gouv.fr/api/1/datasets/?page_size=1","Libre","Catalogue national français, souvent la source amont des couches locales."),
("hdx-catalogue","HDX (catalogue)","https://data.humdata.org/api/3/action/package_search?rows=1","Libre","Portail humanitaire : frontières, crises, infrastructures."),
]

def probe(s):
    sid, fam, name, url, method = s[0], s[1], s[2], s[3], s[4]
    req = urllib.request.Request(url, method=method, headers={"User-Agent": UA, "Accept": "application/json,text/csv,application/xml,*/*"})
    if method == "POST":
        req.add_header("Content-Type", "application/json")
        req.data = b'{"query":"","page":1}'
    try:
        with urllib.request.urlopen(req, timeout=20, context=CTX) as r:
            b = r.read(80)
            return {"status": r.status, "ctype": r.headers.get("content-type", ""), "sample": b[:50].decode("utf-8", "replace")}
    except urllib.error.HTTPError as e:
        return {"status": e.code, "ctype": (e.headers.get("content-type", "") if e.headers else ""), "error": str(e.reason)}
    except Exception as e:
        return {"status": None, "error": type(e).__name__ + ": " + str(e)[:100]}

with ThreadPoolExecutor(max_workers=8) as ex:
    results = list(ex.map(probe, S))
rows = []
for s, r in zip(S, results):
    rows.append(dict(id=s[0], family=s[1], name=s[2], url=s[3], method=s[4], auth=s[5],
                     cadence=s[6], geom=s[7], tracks=s[8], logic=s[9], license=s[10], probe=r))
json.dump({"generated": "2026-12-01", "count": len(rows), "sources": rows,
           "socles": [dict(id=x[0], name=x[1], url=x[2], auth=x[3], note=x[4]) for x in Socles]},
          open("catalogue_live_sources.json", "w"), ensure_ascii=False, indent=1)
ok = sum(1 for r in results if r.get("status") and 200 <= r["status"] < 300)
auth = sum(1 for r in results if r.get("status") in (401, 403))
bad = [s[0] for s, r in zip(S, results) if not r.get("status") or r["status"] >= 500]
for s, r in zip(S, results):
    print(f"{s[0]:<20}{str(r.get('status')):<6}{s[1][:16]:<17}{s[2][:34]:<35}{r.get('error','')}")
print(f"\nTOTAL {len(S)} | 2xx {ok} | 401/403 {auth} | problèmes {bad}")
