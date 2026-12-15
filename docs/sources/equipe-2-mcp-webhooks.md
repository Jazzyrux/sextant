# Équipe 2 — MCP, webhooks et flux poussés

Recensement, essais réels et branchement pour ATLAS. Mesures faites le
**15 décembre 2026, 00:12–00:26 UTC** depuis le VM de test, avec `curl`,
`fetch` Node 24 et des poignées de main JSON-RPC réelles. Les preuves brutes
sont dans [`_equipe2/`](_equipe2/) (`mcp.json`, `webhooks.json`,
`remote-probe.json`, `snapshots/`).

Organisation : un agent a recensé et testé les serveurs MCP, un autre a testé
chaque endpoint de flux en vrai, le branchement a été fait dans `public/atlas/`
(modules et données), puis un vérificateur distinct a relu et contredit.

## Lecture rapide

| Volet | Chiffre mesuré |
| --- | --- |
| Serveurs MCP recensés | **36** : 27 joignables, 9 refusés |
| MCP joignables | 20 HTTP sans clé, 1 HTTP avec clé à l'appel, 1 HTTP avec compte, 5 stdio |
| Appels de flux mesurés | **26** : 14 exploitables, 1 avec client MQTT, 2 vides ce jour, 5 non localisables, 4 refusés |
| Couches branchées sur le globe | **6** (un fichier par couche logique dans `public/atlas/connectors/`) |
| Points posés | 49 séismes · 39 inondations · 7 cyclones · **32 incendies** · 786 navires · 35 alertes météo |
| Tracés complets | 15 polylignes de cyclone (83 sommets) · 433 anneaux de feux · 35 anneaux d'alertes |
| Publication du site | **refusée par la garde Freebuff** : production et preview appartiennent à d'autres chats (voir §4) |

---

## 1. Serveurs MCP

Un serveur MCP se branche **côté outil** (réglages MCP de Freebuff, Claude,
Codex), **jamais dans le site** : ATLAS n'a aucun client MCP dans le
navigateur. Les serveurs `stdio` (npm) ne s'ajoutent pas comme URL distante : ils
demandent une installation locale (`npx -y …`) par un agent, sur une machine
avec Node 24.

### 1.1 Déjà utilisable par les agents (dans le dépôt, rien à connecter)

| Serveur | Transport | Outils mesurés | Usage |
| --- | --- | --- | --- |
| `sextant-3d` — `mcp/sextant-3d/server.mjs` (`.mcp.json`) | stdio | 11 | Coffre Obsidian en lecture seule, bibliothèque front, pont Revit ; 4 ressources |
| `sextant` — `server/mcp/stdio.js` | stdio | 31 | Outils du globe (`get_earthquakes`, `get_cyclones`, `get_fire_perimeters`, `aircraft_in_area`, `vessels_in_area`, `situation_brief`…) ; demande l'app sur `localhost:4173` |
| `sextant-pipeline` — `services/pipeline/mcp-stdio.mjs` | stdio | 25 | pipeline, sources, CKAN, chercheurs d'entreprises, couches, `atlas_*` |
| MCP maison sur HTTP `POST /mcp` (service pipeline) | Streamable HTTP | 11 | même serveur que `sextant-3d` ; en-tête `x-sextant-secret` obligatoire (503 sans secret configuré, 401 mauvais en-tête) |

Ce qui manque aux agents : géocodage OSM, météo Open-Meteo, statistiques
(Eurostat, Banque mondiale), données ouvertes hors CKAN, recherche web.

### 1.2 Joignables au relevé (27)

Test réel : `initialize` JSON-RPC puis `tools/list` sur chaque URL Streamable
HTTP (`Content-Type: application/json`, `Accept: application/json,
text/event-stream`, `MCP-Protocol-Version: 2025-06-18`), poignée de main stdio
pour les paquets npm. Un `tools/list` 200 prouve que le serveur répond et
publie ses outils, pas qu'un appel métier aboutit (quota, clé).

| Serveur | Thème | Transport / URL | Auth | Outils (noms) | Essai réel | Gain pour ATLAS |
| --- | --- | --- | --- | --- | --- | --- |
| data.gouv.fr MCP (DINUM) | données ouvertes | HTTP `https://mcp.data.gouv.fr/mcp` | aucune, lecture seule | 10 : `search_datasets`, `query_resource_data`, `get_dataset_info`… | 200, 331 ms, 10 | jeux de données français requêtables (MIT, Licence Ouverte 2.0) |
| openstreetmap-mcp-server | géo/carto | HTTP `https://openstreetmap.caseyjhand.com/mcp` | aucune | 6 : `openstreetmap_search_places`, `reverse_geocode`, `query_nearby`, `query_bbox`… | 200, 128 ms, 6 | géocodage et Overpass, même socle qu'ATLAS (OSM ODbL) |
| open-meteo-mcp-server | météo | HTTP `https://open-meteo.caseyjhand.com/mcp` | aucune | 11 : `openmeteo_get_forecast`, `get_flood`, `get_marine`, `get_air_quality`, `get_historical`… | 200, 277 ms, 11 | prévisions, crues, air, marine (données CC BY 4.0) |
| nws-weather-mcp-server | météo | HTTP `https://nws.caseyjhand.com/mcp` | aucune | 10 : `nws_search_alerts`, `nws_get_alert`, `nws_get_forecast`… | 200, 273 ms, 10 | alertes météo US avec zones |
| france-data-mcp | entreprises, France | HTTP `https://france-data-mcp.vercel.app/mcp` | aucune | entreprises SIREN/SIRET, santé, immobilier | 200 | entreprises françaises (serveur communautaire, licence non vérifiée) |
| eurostat-mcp-server | stats | HTTP `https://eurostat.caseyjhand.com/mcp` | aucune | 8 : `eurostat_search_datasets`, `query_dataset`… | 200, 251 ms, 8 | séries européennes NUTS (CC BY 4.0) |
| worldbank-mcp-server | stats | HTTP `https://worldbank.caseyjhand.com/mcp` | aucune | 9 : `worldbank_search_indicators`, `get_data`, `get_poverty`… | 200, 330 ms, 9 | indicateurs pays, pauvreté, projets (CC BY 4.0) |
| InfraNode | données urbaines DE | HTTP `https://mcp.infranode.dev/mcp` | aucune | 12 : `air_quality`, `weather`, `transit_departures`, `pois`, `sources`… | 200, 495 ms, 12 (session `Mcp-Session-Id`) | air, météo, transports, POI de 84 villes allemandes |
| StatsMCP | stats | HTTP `https://statsmcp.dev/mcp` | aucune | offices statistiques nationaux | 200 | séries statistiques officielles |
| Statsnet | entreprises | HTTP `https://statsnet.co/mcp` | aucune, usage limité | fiches d'entreprises | 200 | compléments de fiches sociétés |
| Exa MCP | recherche | HTTP `https://mcp.exa.ai/mcp` | aucune (quota), clé/OAuth optionnels | 2 : `web_search_exa`, `web_fetch_exa` | 200, 105 ms, 2 | recherche web + lecture de pages |
| DeepWiki MCP | recherche | HTTP `https://mcp.deepwiki.com/mcp` | aucune | 3 : `ask_wiki_question`, `read_wiki_contents`, `read_wiki_structure` | 200, 261 ms, 3 | comprendre un dépôt public sans le cloner |
| Parallel MCP | recherche | HTTP `https://mcp.parallel.ai/mcp` | aucune, débit réduit | 7 : `web_search`, `web_fetch`, `find_verticals`… | 200, 85 ms, 7 | seconde source de recherche web |
| Context7 | documentation | HTTP `https://mcp.context7.com/mcp` | aucune | 2 : `resolve-library-id`, `query-docs` | 200, 26 ms, 2 | documentation à jour des bibliothèques (MIT) |
| Firecrawl MCP | recherche | HTTP `https://mcp.firecrawl.dev/v2/mcp` | aucune pour 3 outils | 3 : `firecrawl_scrape`, `firecrawl_search`, `firecrawl_parse` | 200, 28 ms, 3 | scraper une page publique sans installation |
| Geloky Geocoding | géo/carto | HTTP `https://geloky.com/mcp` | clé `X-Api-Key` à l'appel (0,001 $/géocodage) | 14 : `geocode`, `reverse_geocode`, `route`, `distance_matrix`… | 200, 465 ms, 14 | géocodage/routes si un quota payant est accepté |
| Callejear Germany | géo/carto | HTTP `https://callejear.de/api/mcp` | aucune (30/min, 100/j) | 5 : `callejear_search_streets`, `get_street_context`… | 200, 195 ms, 5 | rues et communes historiques allemandes |
| noaa-climate-mcp-server | météo/climat | HTTP `https://noaa-climate.caseyjhand.com/mcp` | aucune à la liste ; jeton CDO à l'appel | 11 : `noaa_climate_fetch_data`, `get_normals`, `search_storm_events`… | 200, 255 ms, 11 | historique climat US, normales, catastrophes |
| Google Maps MCP | cartographie | HTTP `https://mapstools.googleapis.com/mcp` | clé facturée à l'appel | liste lisible sans clé | 200 (liste) | itinéraires/géocodage Google si clé payée |
| Hugging Face MCP | IA/modèles | HTTP `https://huggingface.co/mcp` | compte / OAuth | — | compte requis | modèles et datasets HF |
| Microsoft Learn MCP | documentation | HTTP | aucune | documentation Microsoft | 200 | docs Azure/.NET |
| AWS Knowledge MCP | documentation | HTTP | aucune | documentation AWS | 200 | docs AWS |
| `eu-nordic-open-data-mcp` | entreprises, ouvertes | stdio `npx -y eu-nordic-open-data-mcp` | aucune | 52 : entreprises nordiques, marchés publics, ports, alertes… | poignée de main OK, 52 outils, exit 0 | données nordiques |
| `@aborruso/ckan-mcp-server` | données ouvertes | stdio `npx -y @aborruso/ckan-mcp-server` | aucune | 20 : `ckan_package_search`, `datastore_search_sql`, `find_portals`… | poignée de main OK, 20 outils, exit 0 | n'importe quel portail CKAN (MIT) |
| `geocode-mcp` | géographie | stdio `npx -y geocode-mcp` | aucune | 4 : `geocode`, `reverse_geocode`, `distance_between` | poignée de main OK, 4 outils, exit 0 | géocodage libre local (MIT ; OSM ODbL) |
| MongoDB MCP Server 3.5.0 | bases | stdio `npx -y mongodb-mcp-server --readOnly` | chaîne de connexion | 18 : `find`, `aggregate`, `collection-schema`… | poignée de main OK, 18 outils | inspection Mongo en lecture seule (Apache-2.0) |
| `@modelcontextprotocol/server-postgres` 0.6.2 | bases | stdio `npx -y …server-postgres <url>` | URL PostgreSQL | 1 : `query` | poignée de main OK, 1 outil | PostgreSQL local ; **paquet archivé**, à remplacer |
| `postgres-mcp` 1.0.4 | bases | stdio | — | — | **refusé** : exit 2, erreur de syntaxe du binaire | non utilisable ici |

### 1.3 Refusés au relevé (9) et pourquoi

| Serveur | URL / paquet | Code observé | Raison |
| --- | --- | --- | --- |
| Mapbox MCP | `https://mcp.mapbox.com/mcp` | 401, 21 ms | `Bearer token required`, OAuth obligatoire |
| Supabase MCP | `https://mcp.supabase.com/mcp` | 401, 30 ms | `No access token provided`, OAuth + projet |
| Neon MCP | `https://mcp.neon.tech/mcp` | 401, 186 ms | `No authorization provided` |
| Cloudflare MCP | `https://mcp.cloudflare.com/mcp` | 401, 39 ms | OAuth obligatoire |
| GitHub MCP distant | `https://api.githubcopilot.com/mcp/` | 401, 114 ms | `missing required Authorization header` (PAT/OAuth) |
| Global Database MCP | `https://mcp.globaldatabase.com/mcp` | 401, 309 ms | `invalid_token`, compte payant |
| TerraLab MCP | `https://mcp.terra-lab.ai/mcp` | 401, 141 ms | OAuth navigateur obligatoire |
| Tavily MCP | `https://mcp.tavily.com/mcp` | 401, 15 ms | clé/OAuth requis |
| `postgres-mcp` 1.0.4 | npm | exit 2 | `Syntax error: "(" unexpected` sur le script bin |

Hors recensement : `mystreetdata` HTTP 502 et `lake-level-mcp` HTTP 404
(adresses annoncées non joignables le 15/12/2026).

### 1.4 Ce que Jules doit connecter dans Freebuff

Sans clé ni compte, à connecter tel quel (Streamable HTTP) :

| Priorité | Serveur | URL |
| --- | --- | --- |
| 1 | data.gouv.fr MCP | `https://mcp.data.gouv.fr/mcp` |
| 2 | openstreetmap-mcp-server | `https://openstreetmap.caseyjhand.com/mcp` |
| 3 | open-meteo-mcp-server | `https://open-meteo.caseyjhand.com/mcp` |
| 4 | nws-weather-mcp-server | `https://nws.caseyjhand.com/mcp` |
| 5 | france-data-mcp | `https://france-data-mcp.vercel.app/mcp` |
| 6 | eurostat-mcp-server | `https://eurostat.caseyjhand.com/mcp` |
| 7 | worldbank-mcp-server | `https://worldbank.caseyjhand.com/mcp` |
| 8 | InfraNode | `https://mcp.infranode.dev/mcp` |
| 9 | StatsMCP | `https://statsmcp.dev/mcp` |
| 10 | Exa MCP | `https://mcp.exa.ai/mcp` |
| 11 | DeepWiki MCP | `https://mcp.deepwiki.com/mcp` |
| 12 | Parallel MCP | `https://mcp.parallel.ai/mcp` |
| 13 | Context7 | `https://mcp.context7.com/mcp` |
| 14 | noaa-climate-mcp-server | `https://noaa-climate.caseyjhand.com/mcp` |
| 15 | Statsnet | `https://statsnet.co/mcp` |

Avec compte ou clé, seulement si le compte existe : Mapbox, GitHub, Supabase,
Neon, Cloudflare (OAuth) ; Global Database, Google Maps, Geloky (clé payante) ;
Hugging Face (compte). Ne jamais coller une clé dans le dépôt ou le chat : la
mettre dans les Secrets du projet ou les réglages du client MCP.

En stdio, pour les agents (pas en URL Freebuff) : `sextant-3d` est déjà dans
`.mcp.json` ; `@aborruso/ckan-mcp-server`, `geocode-mcp`, `eu-nordic-open-data-mcp`,
`mongodb-mcp-server` se lancent par `npx -y …`.

Fiches complètes (36 entrées : outils, latence, licence, verdict) :
[`_equipe2/mcp.json`](_equipe2/mcp.json) et [`_equipe2/mcp.md`](_equipe2/mcp.md).

---

## 2. Webhooks et flux poussés — essais réels

### 2.1 Résultat par thème

| Thème | Endpoint retenu | HTTP | Latence | Octets | Format | Éléments | CORS | Licence | Verdict / couche |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Séisme | USGS `summary/2.5_day.geojson` | 200 | 75 ms | 35 098 | GeoJSON | 49 | `*` | domaine public USGS | **exploitable, direct** → couche `seisme` |
| Séisme | USGS `significant_week.geojson` | 200 | 7 ms | 1 829 | GeoJSON | 2 | `*` | domaine public | exploitable |
| Séisme | EMSC FDSN `format=json&limit=50` | 200 | 431 ms | 27 282 | JSON FDSN | 50 | `*` | CC BY 4.0 | exploitable |
| Séisme | EMSC `format=geojson` | **400** | 352 ms | 236 | JSON erreur | 0 | — | — | **refusé** : format inconnu, utiliser `format=json` |
| Séisme push | EMSC WebSocket `standing_order/websocket` | 101 | ~0,5 s | 1 trame en 8 s | JSON `Feature` | 1 | n/a | CC BY 4.0 | push exploitable (client WS à écrire) |
| Inondation | GDACS `SEARCH?eventlist=FL` fenêtre 30 j | 200 | 1,3 s | 50 970 | GeoJSON points | 39 | absent | CC BY 4.0 | **exploitable, instantané** → couche `inondation` |
| Inondation | GDACS `eventlist=FL` sans dates | 200 | ~13 s | — | GeoJSON | ≤100 | absent | CC BY 4.0 | piège : plafonne à 100 |
| Inondation | NWS `alerts/active?event=Flood,Warning` | 200 | 377 ms | 208 | GeoJSON vide | 0 | `*` | domaine public | vide avec ce filtre (NWS ne prend pas deux événements) |
| Cyclone | GDACS `SEARCH?eventlist=TC` 30 j | 200 | 0,7 s | 9 530 | GeoJSON | 7 (2 courants) | absent | CC BY 4.0 | **exploitable, instantané** → couche `cyclone` |
| Cyclone | GDACS géométrie BERTRAND-27 | 200 | 1,5 s | 520 255 | GeoJSON | 137 : 1 point, 81 polygones, 55 lignes | absent | CC BY 4.0 | tranche complète (lignes `Line_Line_*`) |
| Cyclone | GDACS géométrie YANI-26 | 200 | 1,0 s | 322 721 | GeoJSON | 56 : 1 point, 42 polygones, 13 lignes | absent | CC BY 4.0 | idem |
| Cyclone | NOAA NHC `CurrentStorms.json` | 200 | 20 ms | 24 | JSON | 0 | absent | domaine public | vide (aucun cyclone actif ce jour) |
| Cyclone | GDACS `alertlevel=Red;Orange` 30 j | **204** | 2 ms | 0 | vide | 0 | absent | — | aucun cyclone orange/rouge ces 30 jours |
| Incendie | WFIGS GeoJSON simplifié `maxAllowableOffset=0.02` | 200 | 458 ms | 210 623 | GeoJSON | 32 polygones | `*` | domaine public US | **exploitable, direct** → couche `incendie` |
| Incendie | WFIGS `returnCountOnly=true` | 200 | 61 ms | 12 | JSON `{count:32}` | 32 | `*` | domaine public | exploitable |
| Incendie | WFIGS sans simplification | 200 | 632 ms | 3 296 943 | GeoJSON | 32 | `*` | domaine public | trop lourd brut |
| Maritime | Digitraffic AIS REST `/locations` | 200 | 70 ms | 327 547 | GeoJSON | 786 navires | `*` | CC BY 4.0 | **exploitable, direct** → couche `maritime` |
| Maritime | Digitraffic sans `Accept-Encoding: gzip` | **406** | 55 ms | 70 | texte | 0 | — | — | gzip obligatoire (le navigateur l'envoie seul) |
| Maritime push | Digitraffic MQTT over WSS `:443/mqtt` | 101 | ~0,5 s | 0 trame en 6 s | MQTT | 0 | n/a | CC BY 4.0 | exploitable avec client MQTT (non embarqué) |
| Maritime | AISStream `wss://stream.aisstream.io/v0/stream` sans clé | **1006** | 6 005 ms | 0 | WS fermé | 0 | n/a | — | **refusé** : clé requise ; service ferme le 31/12/2026 |
| NOTAM | FAA `external-api.faa.gov/notamapi/v1/notams` | **401** | 74 ms | 49 | JSON erreur | 0 | absent | compte requis | **refusé** : `client_id`/`client_secret` obligatoires ; aucun flux NOTAM ouvert testé |
| Alertes météo | NWS `alerts/active?severity=Severe,Extreme` | 200 | 363 ms | 797 025 | GeoJSON | 155 (35 polygones, 120 sans géométrie sur l'instantané retenu ; 34/121 au premier relevé) | `*` | domaine public US | **exploitable, direct** → couche `alertes-meteo` |
| Alertes météo | NWS `alerts/active` complet | 200 | 440 ms | 3 291 752 | GeoJSON | 735 (46 polygones) | `*` | domaine public | exploitable mais lourd |
| Alertes météo | MeteoAlarm Atom France | 200 | 328 ms | 4 031 | Atom + CAP | 2 | absent | ≃ CC BY 4.0 | exploitable via instantané, mais **non branché** : zones NUTS3 sans coordonnées (pas de table de centroïdes) |
| Alertes météo | MeteoAlarm API JSON France | 200 | 862 ms | 177 850 | JSON | — | absent | ≃ CC BY 4.0 | idem |
| Marchés | Frankfurter `api.frankfurter.app/latest` | 200 | 83 ms | 442 | JSON | taux BCE 2026-12-14 | absent | BCE | exploitable, **non localisable** |
| Marchés | CoinGecko `simple/price?ids=bitcoin&vs_currencies=usd` | 200 | 30 ms | 25 | JSON | 45 694 | `*` | CoinGecko | exploitable, **non localisable** |
| Marchés | Binance `ticker/24hr?symbol=BTCUSDT` | **451** | 17 ms | 224 | JSON erreur | 0 | absent | — | **refusé** (restriction géographique du VM) |
| Publications GitHub | `api.github.com/repos/Jazzyrux/sextant/releases?per_page=5` | 200 | 408 ms | 882 094 | JSON | 5 (dernière `terrain-2026-12`, 2026-12-14T15:54Z) | `*` | GitHub ToS / MIT | exploitable, **non localisable**, quota 60/h/IP |
| Publications GitHub | `.../events?per_page=30` | 200 | 1 710 ms | 448 554 | JSON | 30 | `*` | idem | idem |
| Publications GitHub | `.../commits?per_page=5` | 200 | 135 ms | 10 290 | JSON | 5 (dernier `9543dbb8`) | `*` | idem | idem |

### 2.2 Push, polling, CORS

- **Vrais push keyless testés** : EMSC WebSocket (séisme, trame JSON reçue) et
  Digitraffic MQTT over WSS (poignée 101, abonnement MQTT à écrire).
- **Push à clé refusé** : AISStream (1006 sans clé) ; FAA NOTAM (401).
- **Polling seulement** : USGS (5 min), GDACS, NWS, WFIGS, MeteoAlarm, GitHub
  API, marchés. Un vrai webhook entrant (GitHub, etc.) exige un serveur
  réceptacle ; le site publié est un Worker statique : **seul le polling est
  possible**.
- **CORS** : USGS, EMSC HTTP, WFIGS, Digitraffic REST, NWS, CoinGecko et GitHub
  API renvoient `Access-Control-Allow-Origin: *` → lisibles directement dans le
  navigateur. GDACS, NHC, MeteoAlarm et Frankfurter n'envoient aucun en-tête
  CORS → le site statique sert l'instantané mesuré.
- **Marchés et publications GitHub ne sont pas localisables** : pas de couche
  sur le globe. Un marché n'a pas de position ; un dépôt GitHub non plus.

### 2.3 Refusés, et pourquoi

| Source | Code | Raison |
| --- | --- | --- |
| EMSC `format=geojson` | 400 | format inconnu de ce service ; `format=json` marche |
| AISStream sans clé | WS 1006 | clé obligatoire ; service annoncé fermé le 31/12/2026 |
| FAA NOTAM | 401 | identifiants `client_id`/`client_secret` requis |
| Binance | 451 | restriction géographique du VM |
| `postgres-mcp` (MCP) | exit 2 | binaire npm cassé |
| Mapbox, Supabase, Neon, Cloudflare, GitHub MCP, Global Database, TerraLab, Tavily | 401 | authentification/OAuth obligatoire (voir §1.3) |

Instantanés bornés fournis (bruts, ≤ 0,8 Mo chacun) :
`_equipe2/snapshots/` — `seisme.json` (49), `seisme-emsc.json` (50),
`inondation.json` (39), `cyclone.json` (7) + géométries `cyclone-1001353` (137)
et `cyclone-1001356` (56), `incendie.json` (32), `maritime.json` (786),
`alertes-meteo.json` (155), `alertes-meteo-meteoalarm-fr.xml` (2).
Métadonnées : [`_equipe2/_meta.json`](_equipe2/_meta.json).

---

## 3. Branchement sur le globe

Six couches logiques, **un fichier par couche** dans
`public/atlas/connectors/<id>.json` (générées par
`node scripts/build-connector-layers.mjs` à partir des instantanés mesurés),
plus `index.json`. Aucun fichier de `public/data/` ni de `services/pipeline/`
n'est touché.

| Couche | Fichier | Points | Tracés | Lecture | Licence / attribution |
| --- | --- | --- | --- | --- | --- |
| Séismes planétaires · USGS 24 h | `seisme.json` | 49 | — | direct si CORS, repli instantané | Domaine public · USGS |
| Inondations · GDACS 30 jours | `inondation.json` | 39 | — | instantané (sans CORS) | CC BY 4.0 · GDACS / OCHA-UNOSAT & JRC-ECHO |
| Cyclones · GDACS + trace complète | `cyclone.json` | 7 | 15 polylignes (83 sommets) | instantané (sans CORS) | CC BY 4.0 · GDACS / JTWC |
| Incendies · périmètres WFIGS (NIFC) | `incendie.json` | 32 dérivés | 433 anneaux fermés | direct si CORS, repli instantané | Domaine public US · NIFC / WFIGS |
| Trafic maritime · Digitraffic AIS | `maritime.json` | 786 | — | direct si CORS, repli instantané | CC BY 4.0 · Digitraffic / Fintraffic |
| Alertes météo · NWS (États-Unis) | `alertes-meteo.json` | 35 dérivés | 35 anneaux fermés | direct si CORS, repli instantané | Domaine public US · NOAA / NWS |

Règles appliquées :

- **Donnée localisable toujours posée** : un point par événement ou par navire ;
  pour les surfaces (incendies, alertes), un **point dérivé** = centroïde de
  l'anneau principal, ou centre de boîte des coordonnées publiées quand tous les
  anneaux sont dégénérés (2 incendies WFIGS du relevé) : les 32 incendies de
  l'instantané sont posés. Les 120 alertes NWS sans polygone ne sont pas
  localisables depuis la réponse (zones UGC sans table) : elles ne sont pas
  inventées sur la carte et la fiche le dit.
- **Donnée linéaire en ligne complète** : `ATLAS_LIVE.setExternal` accepte
  désormais `lines` et `closed` ; chaque polyligne est projetée sommet par
  sommet, sans échantillonnage. Pour un cyclone, les segments `Line_Line_*` sont
  chaînés tant qu'ils se touchent et chaque sommet est conservé ; une coupure
  ouvre une nouvelle polyligne (aucun trait inventé entre deux morceaux
  disjoints). Pour un feu ou une alerte, chaque anneau est fermé au tracé.
- **Liste unique `Couches`** : le module `public/atlas/connectors-layers.js`
  ajoute un bloc « Flux poussés » dans `#edgeLayers .tray`, avec les mêmes lignes
  `.layer` (interrupteur, pastille, compteur), filtrées par la recherche unique
  `layers-search.js`. Le site reste statique : un flux CORS est relu à
  l'activation puis à la cadence de sa source (5 min USGS, 2 min AIS, 5 min
  WFIGS/NWS). Un refus réseau retombe sur l'instantané et l'état le dit ; une
  réponse directe valide mais vide (0 événement) est un vrai zéro et remplace
  l'instantané au lieu de faire croire à des événements périmés.
- **Rien de cassé** : les gestes, le relief, le fondu DVF et les parcelles ne
  sont pas modifiés ; seule la boucle de dessin des points externes de
  `live-layers.js` gagne le tracé des lignes, après les points.

Vérification locale :

```
node scripts/build-connector-layers.mjs
node --test tests/atlas-inventory.test.mjs tests/atlas-connectors.test.mjs
npm run build
```

14 tests passent (9 existants + 5 nouveaux : fichiers par couche, trace de
cyclone complète, 32 incendies et polygones + points dérivés, repli
instantané/direct avec réponse vide réelle, tracés dessinés en entier et
compteur d'éléments posés).

---

## 4. Vérification en ligne, refus et tête de `main`

- **`main` poussée** sur `ssh://git@github.com/Jazzyrux/sextant.git` :
  `4a4c3786` (couches) après `60d86ae0` (sources), rebasés sur la tête
  concurrente `12815f3a` de l'équipe 3 (`public/atlas/open-bases.js` conservé,
  les deux blocs coexistent dans `index.html`). Le commit de cette note suit.
- **Republication refusée par la plateforme Freebuff** : la production
  `https://sextant-application-wgbp6l.freebuff.site` a été publiée pour la
  dernière fois depuis un autre chat (« Équipe 3 — bases de données ouvertes »)
  et la preview depuis encore un autre chat (« Toutes les sources — rebrancher
  toutes les couches »). La garde exige un accord explicite de Jules pour
  remplacer le site par la version de ce chat (`replaceChat`). Aucun déploiement
  n'a donc été forcé.
- **Une seule mesure en ligne** (sur la production existante, non republiée) :
  `GET /atlas/connectors/index.json` → **HTTP 200, 17620 octets, 234 ms**, mais
  le corps est `text/html` (la page de l'application, repli SPA) : la
  production en ligne **ne sert pas encore** les six couches. Le build local
  (`npm run build`, `dist/atlas/connectors/*`, `dist/atlas/connectors-layers.js`)
  est prêt ; il faut soit confirmer le remplacement depuis ce chat, soit
  republier depuis le chat qui détient le site.
- **Vérificateur distinct** : un auditeur séparé a relu les fichiers et
  contredit trois points, corrigés depuis — 2 incendies WFIGS dégénérés
  avaient perdu leur point dérivé (32/32 désormais), un flux direct vide
  retombait sur l'instantané (vrai zéro désormais), le compteur d'objets posés
  oubliait les tracés (corrigé) ; les compteurs NWS sont alignés sur
  l'instantané (35 polygones / 120 sans géométrie) et le générateur écrit un
  index reproductible (sans horodatage variable).
- **Non vérifié** : le rendu réel des six couches dans un navigateur sur le site
  publié (la publication étant refusée). Les tests couvrent le moteur, les
  fichiers et le repli en VM, pas le dessin à l'écran.
