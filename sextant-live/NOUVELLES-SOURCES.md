# Nouvelles sources live temps réel — branchées

Les 42 lignes confirmées ci-dessous **sont branchées** dans l'arbre `sextant/`
(`src/live/`, `src/layers/liveSources/`, `LAYER_STATE_REGISTRY`, jetons `03`–`18`).
Voir `BRANCHEMENT.md` et `sextant/docs/LIVE-SOURCES.md`. Les deux lignes en refus
(`aisstream`, `openaq`) restent documentées, non branchées.

**Deuxième lot (même journée)** : 215 flux GTFS-RT d'opérateurs issus du
catalogue Mobility Database (jetons `19`–`7g`).

**Troisième lot (même journée)** : 878 flux validés par collecte réelle —
672 systèmes GBFS sans compte (`systems.csv` de MobilityData : découverte
`gbfs.json`, stations géolocalisées avec vélos et bornes disponibles) et
206 flux GTFS-RT supplémentaires. Total : **1 133 flux uniques** (1 135 lignes sondées, 2 doublons fusionnés), regroupés en
**43 couches live** (39 autonomes + 4 couches-monde), 82 entrées de registre,
jetons `03`–`rq`, premier libre `t4`. Les deux
plafonds internes (1 332 jetons, URL de partage) sont tombés : espace de
47 988 jetons et champ `l=` compressé en runs (82 couches = 34 caractères).
Méthode, refus et chiffres : `BRANCHEMENT.md`. Le tableau ci-dessous ne couvre
que le premier lot de 44 lignes.

Sonde du **2026-12-02** : 44 nouvelles sources, **42** répondent, **2** exigent une clé ou un compte, **0** demandent une vérification manuelle.

Registre complet : **157 sources** (113 du catalogue historique + 44 nouvelles), dont **71** à cadence temps réel.

| Protocole | Sources (nouvelles) |
|---|---|
| http-json | 29 |
| http-text | 5 |
| gtfs-rt | 3 |
| ws | 2 |
| mqtt | 2 |
| geojson | 2 |
| sse | 1 |

## Aviation et logistique — 1 source

| Source | Protocole | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| [VATSIM (trafic aérien simulé temps réel)](https://vatsim.dev/api/) | http-json | points | 15 s | Libre | Aéronef sans plan de vol déposé → vol à qualifier | VATSIM, données publiques | `200` |

## Capacités et disponibilités — 1 source

| Source | Protocole | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| [TfL Santander Cycles](https://api.tfl.gov.uk/) | http-json | points | temps réel | Libre | Bornes libres = 0 → station saturée, rééquilibrage | TfL Open Data | `200` |

## Énergie et réseaux — 1 source

| Source | Protocole | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| [CDEC (réservoirs Californie)](https://cdec.water.ca.gov/) | http-json | points, séries | horaire | Libre | Stockage < 30 % de la capacité → tension d'approvisionnement | California DWR, données publiques | `200` |

## Événements et contraintes — 4 sources

| Source | Protocole | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| [NINA / BBK (alertes civiles allemandes)](https://nina.api.proxy.bund.dev/api31/) | http-json | points, polygones | temps réel | Libre | Alerte active sur l'AGS du site → évacuation ou confinement | DL-DE-BY 2.0 | `200` |
| [Seattle Fire 911 (interventions)](https://data.seattle.gov/) | http-json | points | temps réel | Libre | ≥ 5 interventions dans une même cellule 1 km / 1 h → zone à risque | Seattle Open Data | `200` |
| [US CBP — attente aux frontières](https://bwt.cbp.gov/) | http-json | points | horaire | Libre | Attente > 60 min → repli sur un autre poste | Domaine public US | `200` |
| [Wikimedia EventStreams (SSE)](https://wikitech.wikimedia.org/wiki/Event_Platform/EventStreams) | sse | points (géolocalisation partielle) | temps réel (flux continu) | Libre | Pic de modifications sur une page d'entreprise → événement à surveiller | CC0 1.0 (métadonnées d'événements) | `200` |

## Maritime et ports — 2 sources

| Source | Protocole | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| [AISStream (AIS mondial, WebSocket)](https://aisstream.io/documentation) | ws | points | temps réel (< 1 s) | Clé gratuite | AIS muet depuis 6 h alors que le navire est en zone couverte → comportement à instruire | AISStream ToS (données AIS communautaires) | clé (403) |
| [Digitraffic Marine AIS (Finlande)](https://meri.digitraffic.fi/swagger/) | http-json | points | temps réel (1 min) | Libre | Navire immobile > 2 h dans un chenal → avarie ou attente à qualifier | CC BY 4.0 | `200` |

## Météo et aléas — 22 sources

| Source | Protocole | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| [Blitzortung / LightningMaps (impacts de foudre)](https://www.lightningmaps.org/) | ws | points | temps réel (secondes) | Libre (WebSocket public) | ≥ 3 impacts en 5 min dans un rayon de 10 km d'un actif → arrêt des travaux extérieurs | Blitzortung, usage non commercial (attribution) | `101` |
| [ECCC Water Office (Canada)](https://api.weather.gc.ca/) | geojson | points, séries | horaire | Libre | Niveau > seuil d'inondation → site riverain en alerte | Open Government Licence – Canada | `200` |
| [FMI Open Data (Finlande)](https://en.ilmatieteenlaitos.fi/open-data) | http-text | points, séries | 10 min | Libre | Hauteur de vague > 2 m dans le golfe → sortie annulée | CC BY 4.0 (FMI) | `200` |
| [Hong Kong Observatory — alertes](https://www.hko.gov.hk/en/abouthko/opendata_intro.htm) | http-json | points | temps réel | Libre | Signal T8 actif → arrêt des opérations portuaires et aériennes | HKO, réutilisation avec attribution | `200` |
| [Hub'Eau Hydrométrie (France)](https://hubeau.eaufrance.fr/page/api-hydrometrie) | http-json | points, séries | temps réel (5 min) | Libre | Débit > percentile 90 historique de la station → vigilance crue | Licence Ouverte 2.0 | `206` |
| [IMGW (hydrologie Pologne)](https://danepubliczne.imgw.pl/) | http-json | points, séries | horaire | Libre | Niveau au-dessus du seuil d'alerte → restriction de navigation | IMGW, données publiques | `200` |
| [JMA AMeDAS (observations Japon)](https://www.jma.go.jp/bosai/amedas/) | http-text | points, séries | 10 min | Libre | Précipitations > 20 mm/h → suspension de chantier | JMA, attribution | `200` |
| [JMA Bosai — alertes et tsunami](https://www.jma.go.jp/bosai/) | http-json | polygones | temps réel | Libre | Alerte tsunami active → arrêt des opérations portuaires | JMA, attribution | `200` |
| [JMA Bosai — séismes (Japon)](https://www.jma.go.jp/bosai/) | http-json | points | temps réel | Libre | Intensité ≥ 5 faible sur une préfecture → inspection des sites | JMA, réutilisation avec attribution | `200` |
| [Meteoalarm — alertes CAP (flux national)](https://www.meteoalarm.org/en/live/) | http-text | polygones | 5 min | Libre | Alerte orange/rouge ∩ emprise d'un actif → plan de sauvegarde déclenché | EUMETNET Meteoalarm (attribution) | `200` |
| [NIFC — feux de forêt actifs (USA)](https://data-nifc.opendata.arcgis.com/) | geojson | polygones | horaire | Libre | Périmètre à moins de 10 km d'un actif → évacuation à préparer | Domaine public US | `200` |
| [OpenAQ v3 (qualité de l'air mondiale)](https://docs.openaq.org/) | http-json | points, séries | horaire à temps réel | Clé gratuite | Station en panne > 24 h → couverture trouée, ne pas conclure sur la zone | CC BY 4.0 (par jeu) | clé (401) |
| [PegelOnline (voies navigables allemandes)](https://www.pegelonline.wsv.de/webservice/dokuRestapi) | http-json | points, séries | 15 min | Libre | Niveau > repère d'inondation de la station → restriction de navigation | DL-DE-BY 2.0 | `200` |
| [PTWC — bulletins tsunami](https://www.tsunami.gov/) | http-text | polygones | temps réel | Libre | Bulletin « Warning » actif → arrêt des opérations côtières | Domaine public US (NOAA/NWS) | `200` |
| [Sensor.Community (capteurs citoyens)](https://sensor.community/en/sensors/airrohr/) | http-json | points | 2,5 min | Libre | PM2,5 > 25 µg/m³ sur 3 capteurs voisins → pic local confirmé | ODbL (données contributives) | `200` |
| [Singapore NEA (air et météo)](https://data.gov.sg/collections/1704/view) | http-json | points, séries | 1 min à 1 h | Libre | PSI > 100 → activité extérieure réduite | Singapore Open Data Licence | `200` |
| [SMHI Open Data (Suède)](https://opendata.smhi.se/apidocs/) | http-json | points, séries | horaire | Libre | Vent > 21 m/s → arrêt des opérations en hauteur | CC0 / SMHI | `200` |
| [UK Environment Agency — crues](https://environment.data.gov.uk/flood-monitoring/doc/reference) | http-json | points, polygones | 15 min | Libre | Statut de crue « warning » sur la station → site riverain en alerte | Open Government Licence v3.0 | `200` |
| [USDA SNOTEL (neige)](https://wcc.sc.egov.usda.gov/awdbRestApi/swagger-ui/index.html) | http-json | points, séries | horaire | Libre | Équivalent en eau > médiane + 2σ → risque de fonte brutale | Domaine public US | `200` |
| [Waterinfo Vlaanderen (VMM)](https://waterinfo.vlaanderen.be/) | http-json | points, séries | 15 min | Libre | Débit > seuil d'alerte → restriction de navigation | Open data Vlaanderen | `200` |
| [WIS2 Global Broker — Météo-France (MQTT/WSS)](https://wmo-im.github.io/wis2-cookbook/) | mqtt | points, polygones | temps réel (publication WMO) | Libre (everyone/everyone) | Notification `origin/a/wis2/#` sans geometry → écartée du tracé, conservée en métadonnée | WMO WIS2, données ouvertes par centre | `101` |
| [WIS2 Global Broker — NOAA/NWS (MQTT)](https://community.wmo.int/en/wis-20-global-services) | mqtt | points, polygones | temps réel | Libre (everyone/everyone) | Même notification absente des deux brokers → trou de diffusion à signaler | WMO WIS2 / NOAA, domaine public US | `101` |

## Mobilité terrestre — 9 sources

| Source | Protocole | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| [Digitraffic Road (Finlande)](https://tie.digitraffic.fi/swagger/) | http-json | points, lignes | temps réel (1 min, MQTT dispo) | Libre | Température de chaussée < 0 °C et humidité > 80 % → risque de verglas | CC BY 4.0 (Väylävirasto / Traficom) | `200` |
| [Entur GTFS-RT (Norvège)](https://developer.entur.no/open-data/realtime) | gtfs-rt | points | 15 s | Libre | Véhicule hors de son itinéraire théorique > 500 m → déviation | CC BY 4.0 / NLOD | `200` |
| [iRail (trains belges)](https://docs.irail.be/) | http-json | points, séries | temps réel | Libre | Retard > 10 min → alerte correspondance | iRail, données Infrabel (attribution) | `200` |
| [Madrid Informo — trafic](https://datos.madrid.es/) | http-text | points, lignes | 5 min | Libre | Occupation > 80 % sur un axe → délestage | Ayuntamiento de Madrid, données ouvertes | `200` |
| [NDW (trafic routier néerlandais)](https://opendata.ndw.nu/) | http-json | lignes, points | 1 min | Libre | Vitesse < 50 % de la référence sur un tronçon → congestion confirmée | CC0 / NDW open data | `200` |
| [Paris — compteurs vélo](https://opendata.paris.fr/explore/dataset/comptage-velo-donnees-compteurs/) | http-json | points, séries | horaire | Libre | Chute > 50 % vs médiane horaire → perturbations ou météo | Licence Ouverte 2.0 (Ville de Paris) | `200` |
| [SNCF GTFS-RT (retards trains)](https://transport.data.gouv.fr/datasets/horaires-sncf) | gtfs-rt | points, lignes, séries | 2 min | Libre | Retard > 15 min sur la correspondance → itinéraire de repli | Licence Ouverte 2.0 (SNCF) | `200` |
| [TfL Road — perturbations](https://api.tfl.gov.uk/) | http-json | lignes, points | temps réel | Libre | Fermeture sur l'itinéraire → reroutage obligatoire | TfL Open Data | `200` |
| [Tisséo GTFS-RT (Toulouse)](https://transport.data.gouv.fr/datasets/tisseo-reseau-transport-urbain-toulousain) | gtfs-rt | points, lignes | 5 s | Libre | Deux passages consécutifs sans position → véhicule hors service | Licence Ouverte 2.0 (Tisséo) | `200` |

## Observation terrestre — 4 sources

| Source | Protocole | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |
|---|---|---|---|---|---|---|---|
| [CelesTrak (TLE orbitaux)](https://celestrak.org/NORAD/documentation/gp-data-formats.php) | http-json | points (trajectoires) | quotidien | Libre | TLE de plus de 7 jours → position propagée non fiable | CelesTrak, usage libre avec attribution | `200` |
| [INPE DETER (déforestation, Brésil)](https://terrabrasilis.dpi.inpe.br/) | http-json | points, polygones | quotidien | Libre | Alerte dans une aire protégée → infraction à documenter | INPE, données ouvertes (attribution) | `200` |
| [NOAA SWPC — vent solaire L1](https://services.swpc.noaa.gov/) | http-json | séries | 1 min | Libre | Bz < -10 nT pendant 30 min → risque géomagnétique sur GNSS | Domaine public US (NOAA) | `200` |
| [USGS Geomagnetism (observatoires)](https://geomag.usgs.gov/ws/) | http-json | points, séries | 1 min | Libre | Variation > 100 nT/h → perturbation ionosphérique, GNSS dégradé | Domaine public US | `200` |

## Ce que la sonde ne prouve pas

Un 2xx dit que l’endpoint existe et répond depuis ce réseau, pas que la donnée est fraîche, complète, ni que ses droits autorisent la reproduction. Les protocoles poussés (`ws`, `mqtt`) sont vérifiés par une poignée de main réelle (`101 Switching Protocols`) : la sonde ne s’abonne pas, ne consomme pas et ne stocke rien.

