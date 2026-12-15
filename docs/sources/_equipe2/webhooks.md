# Équipe 2 — Webhooks et flux poussés : relevé réel

Mesures faites le **15 décembre 2026, 00:12–00:26 UTC** depuis le VM de test, avec `curl` et `fetch` Node 24.
Chaque endpoint a été appelé pour de vrai. Les chiffres ci-dessous sont ceux observés ; le détail structuré est dans [`webhooks.json`](webhooks.json) et les réponses brutes bornées dans [`snapshots/`](snapshots/) (métadonnées dans [`_meta.json`](_meta.json)).

**26 appels mesurés** : 14 exploitables, 1 exploitable avec client MQTT, 2 exploitables mais vides le jour du test, 5 exploitables non localisables (marchés, GitHub), 4 refusés.

## Lecture rapide

| Thème | Endpoint retenu | État | Format | CORS | Licence | Couche globe ? |
| --- | --- | --- | --- | --- | --- | --- |
| Séisme | USGS `2.5_day.geojson` (49 événements, 35 098 o, 75 ms) + EMSC FDSN `format=json` (50 événements, 27 282 o, 431 ms) | 200 | GeoJSON / JSON FDSN | `*` | domaine public USGS ; CC BY 4.0 EMSC | **oui** (points) |
| Séisme temps réel | EMSC WebSocket `wss://www.seismicportal.eu/standing_order/websocket` | 101, 1 trame JSON en 8 s | JSON `Feature` | n/a (WS) | CC BY 4.0 | **oui** (points, push) |
| Inondation | GDACS `SEARCH?eventlist=FL…` fenêtre 30 j (39 épisodes, 50 970 o, 1,3 s) | 200 | GeoJSON (points centroïdes) | absent | CC BY 4.0 (GDACS) / RSS « public domain » | **oui** (points, instantané) |
| Cyclone | GDACS `eventlist=TC` fenêtre 30 j : 7 épisodes, **2 courants** (BERTRAND-27, YANI-26), 9 530 o | 200 | GeoJSON (points) + géométrie 137 features (55 lignes, 81 polygones) | absent | CC BY 4.0 | **oui** (points + **lignes complètes**) |
| Incendie | WFIGS `WFIGS_Interagency_Perimeters_Current` : 32 périmètres, 210 623 o simplifié (0,46 s) | 200 | GeoJSON | `*` | domaine public US / WFIGS Public | **oui** (polygones + points dérivés) |
| Trafic maritime | Digitraffic AIS REST : 786 navires, 327 547 o, 70 ms | 200 | GeoJSON | `*` | CC BY 4.0 | **oui** (points, direct navigateur) |
| Trafic maritime push | Digitraffic MQTT over WSS `wss://meri.digitraffic.fi:443/mqtt` | 101 (poignée), 0 trame sans CONNECT | MQTT | n/a | CC BY 4.0 | oui avec client MQTT (non embarqué) |
| NOTAM | FAA `external-api.faa.gov/notamapi/v1/notams` | **401** | JSON erreur | absent | compte requis | **non** (refusé) |
| Alertes météo | NWS `alerts/active?severity=Severe,Extreme` : 155 alertes, 34 polygones, 797 025 o | 200 | GeoJSON | `*` | domaine public US | **oui** (polygones + point dérivé) |
| Alertes météo Europe | MeteoAlarm Atom France : 2 entrées, 4 031 o ; API JSON France : 177 850 o | 200 | Atom/CAP, JSON | absent | équivalent CC BY 4.0 | oui (zones NUTS3 à résoudre, instantané) |
| Marchés | Frankfurter 442 o ; CoinGecko 25 o ; Binance **451** | 200 / 200 / 451 | JSON | absent / `*` / absent | BCE ; CoinGecko ; — | **non** (pas localisable) |
| Publications GitHub | API releases 5 (882 094 o), events 30 (448 554 o), commits 5 (10 290 o) | 200 | JSON | `*` | GitHub ToS / MIT | **non** (pas localisable) ; polling seulement |

## 1. Séisme

| Endpoint | HTTP | Latence | Octets | Format | Éléments | Fraîcheur | CORS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson` | 200 | 75 ms | 35 098 | GeoJSON | 49 | dernier 2026-12-14T23:27:56Z | `*` | exploitable, direct navigateur |
| `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson` | 200 | 7 ms | 1 829 | GeoJSON | 2 | 2026-12-13T21:13:20Z | `*` | exploitable |
| `https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=50&orderby=time` | 200 | 431 ms | 27 282 | JSON FDSN | 50 | 2026-12-15T00:06:40Z | `*` | exploitable |
| même service avec `format=geojson` | **400** | 352 ms | 236 | JSON erreur | 0 | — | — | refusé : format inconnu, utiliser `format=json` |
| `wss://www.seismicportal.eu/standing_order/websocket` | 101 | ~0,5 s | 1 trame en 8 s | JSON `Feature` (action update) | 1 | 2026-12-15 | n/a | push exploitable |

Débit : USGS rafraîchit toutes les 5 min ; EMSC est continu (WebSocket pour l'alerte, FDSN pour le rattrapage).
Droits : USGS domaine public ; EMSC CC BY 4.0, crédit demandé `Credit: EMSC-CSEM SeismicPortal, https://seismicportal.eu`.
Couche : un point par événement (`coordinates` [lon, lat, profondeur]), propriétés magnitude, lieu, heure, alerte.

## 2. Inondation

| Endpoint | HTTP | Latence | Octets | Format | Éléments | Fraîcheur | CORS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GDACS `SEARCH?eventlist=FL&alertlevel=green;orange;red&fromDate=2026-11-15&toDate=2026-12-15` | 200 | 1,3 s | 50 970 | GeoJSON | 39 épisodes, 0 `iscurrent=true` | modifié 2026-12-14T23:25:08 | absent | exploitable via instantané |
| GDACS `SEARCH?eventlist=FL&alertlevel=Orange;Red&fromDate=2026-09-15&toDate=2026-12-15` | 200 | 1,5 s | 2 676 | GeoJSON | 2 (Orange) | — | absent | exploitable |
| NWS `alerts/active?event=Flood,Warning` | 200 | 377 ms | 208 | GeoJSON vide | 0 | 2026-12-15T00:13:37Z | `*` | vide avec ce filtre |
| NWS `alerts/active` (complet) | 200 | 440 ms | 3 291 752 | GeoJSON | 735 dont 59 inondation (46 polygones) | 2026-12-15T00:13:32Z | `*` | exploitable direct navigateur |

Pièges observés : le filtre `event=Flood,Warning` de NWS ne prend pas deux événements (0 résultat) ; `event=Flood` seul donne aussi 0.
GDACS : `eventlist=FL` sans `/SEARCH` → 404 ; sans dates, `SEARCH` plafonne à 100 événements et prend ~13 s ; `alertlevel=Orange;Red` filtre bien, mais `alertlevel=green;orange;red` renvoie tout (filtre non appliqué).
Le flux complet NWS est gros (3,3 Mo) : préférer `severity=Severe,Extreme` ou filtrer par géométrie.
Couche : GDACS fournit déjà un `geometry` Point centroïde (`point dérivé` de GDACS), à poser partout ; CORS absent → l'instantané servi par le site est obligatoire.

## 3. Cyclone

| Endpoint | HTTP | Latence | Octets | Format | Éléments | Fraîcheur | CORS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GDACS `SEARCH?eventlist=TC&alertlevel=green;orange;red&fromDate=2026-11-15&toDate=2026-12-15` | 200 | 0,7 s | 9 530 | GeoJSON | 7 épisodes, **2 courants** | 2026-12-14T23:35:30 | absent | exploitable |
| GDACS géométrie `eventtype=TC&eventid=1001353&episodeid=50` (BERTRAND-27) | 200 | 1,5 s | 520 255 | GeoJSON | 137 : 1 point, 81 polygones, **55 `LineString`** | 2026-12-14T18:00 | absent | exploitable : trace complet en lignes |
| GDACS géométrie YANI-26 (`eventid=1001356`) | 200 | 1,0 s | 322 721 | GeoJSON | 56 : 1 point, 42 polygones, 13 lignes | 2026-12-14 | absent | exploitable |
| NOAA NHC `https://www.nhc.noaa.gov/CurrentStorms.json` | 200 | 20 ms | 24 | JSON `{"activeStorms": []}` | 0 | — | absent | vide (aucun cyclone actif Atlantique/Est-Pacifique) |
| GDACS `alertlevel=Red;Orange` fenêtre 30 j | **204** | 2 ms | 0 | vide | 0 | — | absent | aucun cyclone orange/rouge ces 30 jours |

Les 2 cyclones courants sont **BERTRAND-27** (eventid 1001353, épisode 50) et **YANI-26** (eventid 1001356, épisode 7), tous deux Green.
Le tracé est dans les `LineString` : `properties.Class` vaut `Line_Line_0`, `Line_Line_1`, … ; les polygones `Poly_Green/Orange/Red` sont les cônes/vent ; le `Point` est le centroïde. **Une donnée linéaire (trace) se dessine en polyligne complète**, pas en points.
NHC : l'API répond mais ne publie trace/KML que pour un cyclone actif ; non testable le 2026-12-15.
CORS absent chez GDACS et NHC → instantané nécessaire (les deux fichiers `cyclone-1001353-geometry.json` et `cyclone-1001356-geometry.json` sont fournis).

## 4. Incendie

| Endpoint | HTTP | Latence | Octets | Format | Éléments | Fraîcheur | CORS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| WFIGS `returnCountOnly=true` | 200 | 61 ms | 12 | JSON `{count:32}` | 32 | — | `*` | exploitable |
| WFIGS GeoJSON complet simplifié (`outFields=*&maxAllowableOffset=0.02`) | 200 | 458 ms | 210 623 | GeoJSON | 32 polygones | quasi temps réel | `*` | exploitable, direct navigateur |
| WFIGS sans simplification (`geometryPrecision=3`) | 200 | 632 ms | 3 296 943 | GeoJSON | 32 | — | `*` | trop lourd brut |

Piège : `outFields` nominal (`attr_*`) ou combiné à `maxAllowableOffset` renvoie HTTP 200 avec `{"error":{"code":400,"details":["'outFields' parameter is invalid"]}}` ; `outFields=*` fonctionne. Les propriétés utiles sont présentes : `poly_IncidentName`, `attr_UniqueFireIdentifier`, `attr_FireDiscoveryDateTime`, `attr_IncidentTypeCategory`, `attr_PercentContained`, `attr_GISAcres`, `attr_POOState`.
Licence : domaine public US (Open Government Data Act 2019), NIFC/WFIGS Public Data ; avertissement NIFC à recopier.
Couche : contour des polygones + point dérivé (centroïde) pour l'étiquette.

## 5. Trafic maritime

| Endpoint | HTTP | Latence | Octets | Format | Éléments | Fraîcheur | CORS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Digitraffic `https://meri.digitraffic.fi/api/ais/v1/locations` | 200 | 70 ms | 327 547 | GeoJSON | 786 navires | 2026-12-15T00:12:08Z (`timestampExternal`) | `*` | exploitable, direct navigateur |
| même URL sans `Accept-Encoding: gzip` | **406** | 55 ms | 70 | texte | 0 | — | — | refusé : gzip obligatoire (le navigateur l'envoie seul) |
| Digitraffic MQTT `wss://meri.digitraffic.fi:443/mqtt` (sous-protocole `mqtt`) | 101 | ~0,5 s | 0 trame en 6 s | MQTT | 0 | — | n/a | exploitable avec client MQTT |
| AISStream `wss://stream.aisstream.io/v0/stream` sans clé | **1006** | 6 005 ms | 0 | WS fermé | 0 | — | n/a | refusé : clé requise |

Digitraffic : classe A seulement, Finlande ; l'en-tête `Digitraffic-User` est demandé par étiquette (non bloquant) ; l'ancienne URL WS `/api/ais/v1/locations` ferme en 1006 (266 ms). Le dépôt note que le service AISStream ferme le 31 décembre 2026 : ne pas en dépendre.
Licence CC BY 4.0, crédit Digitraffic / Fintraffic.

## 6. NOTAM

| Endpoint | HTTP | Latence | Octets | Format | Verdict |
| --- | --- | --- | --- | --- | --- |
| FAA `https://external-api.faa.gov/notamapi/v1/notams?latitude=40&longitude=-74&radius=50` | **401** | 74 ms | 49 | JSON erreur | **refusé** : identifiants `client_id`/`client_secret` requis |

Aucun flux NOTAM public sans clé trouvé/testé. Le SIA France ne publie pas d'API ouverte documentée dans ce relevé. Pas de couche.

## 7. Alertes météo

| Endpoint | HTTP | Latence | Octets | Format | Éléments | Fraîcheur | CORS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| NWS `alerts/active` | 200 | 440 ms | 3 291 752 | GeoJSON | 735, 46 polygones | 2026-12-15T00:13:32Z | `*` | exploitable |
| NWS `alerts/active?severity=Severe,Extreme` | 200 | 363 ms | 797 025 | GeoJSON | 155 (34 polygones, 121 sans géométrie) | 2026-12-15T04:42:00+10:00 | `*` | exploitable, direct navigateur |
| MeteoAlarm atom France `https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-france` | 200 | 328 ms | 4 031 | Atom + CAP | 2 (Haute-Savoie, avalanches modérées) | 2026-12-15T00:05:18Z | absent | exploitable via instantané |
| MeteoAlarm API JSON France `https://feeds.meteoalarm.org/api/v1/warnings/feeds-france` | 200 | 862 ms | 177 850 | JSON | — | — | absent | exploitable via instantané |

NWS fonctionne sans en-tête `User-Agent` personnalisé (200 observé) malgré la recommandation officielle ; 121 alertes Severe/Extreme n'ont pas de polygone (zones UGC) : elles ne sont pas localisables sans table de centroïdes de zones.
MeteoAlarm : HTTP 406 si on envoie `Accept: application/atom+xml` ; l'`Accept` par défaut (navigateur, curl) passe. Les alertes sont par zone NUTS3 sans coordonnées → point dérivé nécessaire (centroïde de zone ou table NUTS3) ; CORS absent → instantané.
Licences : NWS domaine public US ; MeteoAlarm équivalent CC BY 4.0 (droits écrits dans le flux).

## 8. Marchés

| Endpoint | HTTP | Latence | Octets | Format | CORS | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Frankfurter `https://api.frankfurter.app/latest` | 200 | 83 ms | 442 | JSON (taux BCE, date 2026-12-14) | absent | exploitable, **non localisable** |
| CoinGecko `simple/price?ids=bitcoin&vs_currencies=usd` | 200 | 30 ms | 25 | JSON (`45694`) | `*` | exploitable, **non localisable** |
| Binance `ticker/24hr?symbol=BTCUSDT` | **451** | 17 ms | 224 | JSON erreur | absent | **refusé** (restriction géographique du VM) |

Une donnée de marché n'a pas de position : pas de couche sur le globe. À réserver à un indicateur/panneau si un jour utile.

## 9. Publications GitHub

| Endpoint | HTTP | Latence | Octets | Éléments | Quota observé | CORS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `api.github.com/repos/Jazzyrux/sextant/releases?per_page=5` | 200 | 408 ms | 882 094 | 5 (dernière `terrain-2026-12`, 2026-12-14T15:54Z) | 55/60 | `*` | exploitable, non localisable |
| `api.github.com/repos/Jazzyrux/sextant/events?per_page=30` | 200 | 1 710 ms | 448 554 | 30 | 54/60 | `*` | exploitable, non localisable |
| `api.github.com/repos/Jazzyrux/sextant/commits?per_page=5` | 200 | 135 ms | 10 290 | 5 (dernier 9543dbb8, 2026-12-15T00:06Z) | 53/60 | `*` | exploitable, non localisable |

Sans jeton : **60 requêtes/heure/IP** (quota partagé). Les vraies webhooks GitHub demandent un serveur receptacle ; le site publié est un Worker statique : **seul le polling est possible**. Pas de position : pas de couche.

## Ce qui est poussé ou poussable

- **Vrais push keyless testés** : EMSC WebSocket (séisme, trame JSON reçue) ; Digitraffic MQTT over WSS (poignée 101, abonnement MQTT à écrire).
- **Push à clé refusé** : AISStream (1006 sans clé, et ferme le 31/12/2026), FAA NOTAM (401).
- **Pas de push, polling seulement** : USGS, GDACS, NWS, WFIGS, MeteoAlarm (hub PubSubHubbub déclaré mais non testé), GitHub API, marchés.
- **CORS** : seuls USGS, EMSC (HTTP), WFIGS, Digitraffic REST, NWS, CoinGecko et GitHub API renvoient `Access-Control-Allow-Origin: *` et se lisent directement dans le navigateur. GDACS, NHC, MeteoAlarm, Frankfurter et Binance ne renvoient aucun en-tête CORS : pour ces sources, le site statique doit servir un instantané (c'est le rôle de `snapshots/`).
- **Instantanés fournis** (bruts, bornés) : `seisme.json` (49), `seisme-emsc.json` (50), `inondation.json` (39), `cyclone.json` (7) + géométries `cyclone-1001353-geometry.json` (137) et `cyclone-1001356-geometry.json` (56), `incendie.json` (32), `maritime.json` (786), `alertes-meteo.json` (155), `alertes-meteo-meteoalarm-fr.xml` (2).
