# Équipe 2 — MCP : recensement et essais réels (15 décembre 2026)

Relevé fait par requêtes réelles : `initialize` JSON-RPC puis `tools/list` sur chaque
URL en Streamable HTTP (en-têtes `Content-Type: application/json`,
`Accept: application/json, text/event-stream`, `MCP-Protocol-Version: 2025-06-18`),
et poignée de main stdio (`initialize` → `notifications/initialized` → `tools/list`)
pour les paquets npm. Journal brut : `remote-probe.json`, `remote-probe.log`,
`mcp.json` (36 serveurs : 27 joignables, 9 refusés).

**36 serveurs recensés — 27 joignables au relevé, 9 refusés.** Les latences sont
celles du premier `initialize` (ms), pas du serveur chargé. Un `tools/list` 200 ne
prouve pas qu'un appel métier aboutit (quota, clé), il prouve que le serveur répond
et publie ses outils.

## 1. Déjà utilisable par les agents (dans le dépôt, rien à connecter)

| Serveur | Transport | Outils mesurés | Ce qu'il fait |
| --- | --- | --- | --- |
| `sextant-3d` — `mcp/sextant-3d/server.mjs` (déclaré dans `.mcp.json`) | stdio | **11** | Coffre Obsidian en lecture seule (`coffre_contexte`, `coffre_index`, `coffre_chercher`, `coffre_lire_note`, `coffre_taches_globales`, `coffre_apprendre`, `coffre_apprentissages`), bibliothèque front (`bibliotheque_lister`, `bibliotheque_lire`), pont Revit (`revit_geometrie_lire`, `revit_rendre_3d`) + 4 ressources `CONTEXTE`, `INDEX`, `TACHES-GLOBALES`, `APPRENTISSAGES`. |
| `sextant` — `server/mcp/stdio.js` | stdio | **31** | Outils du globe sur l'app lancée (`get_earthquakes`, `get_active_fires`, `get_cyclones`, `get_fire_perimeters`, `aircraft_in_area`, `vessels_in_area`, `next_satellite_pass`, `get_weather_map`, `get_traffic_flow`, `find_cctv_cameras`, `find_infrastructure`, `situation_brief`, `show_in_gods_eye_view`, `panel_request`, `sources_inventory`…). Demande `--api-base http://localhost:4173` et l'app en marche. |
| `sextant-pipeline` — `services/pipeline/mcp-stdio.mjs` | stdio | **25** | `pipeline_status/sources/source/catalog/inspect/survey/analyze/query/records/points/extract/datastore/services/gdp/defibrillators/places/atlas/sqlite/layers/inventory/reconnect` + `atlas_company_search`, `atlas_company_get`, `atlas_coverage`, `atlas_missions`. |
| MCP maison sur HTTP | Streamable HTTP `POST /mcp` du service pipeline | 11 (même serveur que `sextant-3d`) | Exige l'en-tête `x-sextant-secret` = `GEV_PIPELINE_SECRET` ; sans secret configuré le service répond 503, mauvais en-tête 401 (`docs/MCP_SETUP.md`). Ce n'est pas une URL publique sans secret. |

Les agents peuvent donc déjà lire le coffre, le catalogue de sources, les couches,
les points d'entreprises et piloter le globe. Ce qui manque : les services externes
(géocodage OSM, météo Open-Meteo, statistiques, données ouvertes au-delà de CKAN,
recherche web).

## 2. Serveurs MCP publics testés joignables (27)

| Serveur | Éditeur | Thèmes | Transport / URL | Auth | Licence / droits | Outils (nommés) | Essai réel | Gain pour ATLAS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DeepWiki MCP | Cognition (Devin) | recherche | HTTP `https://mcp.deepwiki.com/mcp` | aucune | gratuit, sans compte ; contenus des dépôts sous leur licence | 3 : `ask_wiki_question`, `read_wiki_contents`, `read_wiki_structure` | HTTP 200, 261 ms, 3 outils | comprendre un dépôt public sans le cloner |
| Exa MCP | Exa | recherche | HTTP `https://mcp.exa.ai/mcp` | aucune (quota gratuit), OAuth/clé optionnels | propriétaire ; contenus des sites | 2 : `web_search_exa`, `web_fetch_exa` | HTTP 200, 105 ms, 2 outils | recherche web + lecture de pages propre |
| Context7 | Upstash | recherche | HTTP `https://mcp.context7.com/mcp` | aucune | code MIT ; docs des bibliothèques | 2 : `resolve-library-id`, `query-docs` | HTTP 200, 26 ms, 2 outils | documentation à jour des bibliothèques |
| Parallel MCP | Parallel | recherche | HTTP `https://mcp.parallel.ai/mcp` | aucune (débit réduit) | propriétaire | 7 : `web_search`, `web_fetch`, `web_decisions`, `find_verticals`, `search_vertical`, `image_search`, `send_feedback` | HTTP 200, 85 ms, 7 outils | seconde source de recherche web |
| Firecrawl MCP | Firecrawl | recherche | HTTP `https://mcp.firecrawl.dev/v2/mcp` | aucune pour 3 outils | propriétaire, limites journalières | 3 : `firecrawl_scrape`, `firecrawl_search`, `firecrawl_parse` | HTTP 200, 28 ms, 3 outils | scraper une page publique sans installation |
| Geloky Geocoding | Geloky | géographie, cartographie | HTTP `https://geloky.com/mcp` | clé `X-Api-Key` ou OAuth pour les appels payants | propriétaire, facturé à l'appel (0,001 $ le géocodage) | 14 : `geocode`, `reverse_geocode`, `batch_geocode`, `distance`, `route`, `nearest_location`, `distance_matrix`, `zip_code_lookup`… | HTTP 200, 465 ms, 14 outils | géocodage/routes si un quota payant est accepté |
| InfraNode | InfraNode.dev | données ouvertes, météo, transports | HTTP `https://mcp.infranode.dev/mcp` | aucune, lecture seule | données ouvertes des 84 villes allemandes (licences par jeu) | 12 : `list_cities`, `get_city_overview`, `get_city_resource`, `air_quality`, `weather`, `pois`, `transit_departures`, `station_board_departures`, `station_board_arrivals`, `sources`, `compare` | HTTP 200, 495 ms, 12 outils (session `Mcp-Session-Id` requise pour `tools/list`) | données urbaines allemandes déjà modélisées |
| Callejear Germany | Callejear.de | géographie, cartographie | HTTP `https://callejear.de/api/mcp` | aucune, 30 appels/min, 100/j par origine | catalogue historique non officiel | 5 : `callejear_search_municipalities`, `callejear_search_streets`, `callejear_get_street_context`, `callejear_compare_streets`, `callejear_get_coverage` | HTTP 200, 195 ms, 5 outils | rues et communes historiques allemandes |
| open-meteo-mcp-server | cyanheads (hébergé par caseyjhand) | météo | HTTP `https://open-meteo.caseyjhand.com/mcp` ; npm `@cyanheads/open-meteo-mcp-server` 0.6.2 | aucune | Apache-2.0 ; données Open-Meteo CC BY 4.0 (non commercial gratuit) | 11 : `openmeteo_search_locations`, `openmeteo_get_elevation`, `openmeteo_get_forecast`, `openmeteo_get_historical`, `openmeteo_get_marine`, `openmeteo_get_air_quality`, `openmeteo_get_ensemble`, `openmeteo_get_flood`, `openmeteo_get_climate`, `openmeteo_dataframe_query`, `openmeteo_dataframe_describe` | HTTP 200, 277 ms, 11 outils | prévisions, crues, air, marine, archives |
| nws-weather-mcp-server | cyanheads (caseyjhand) | météo | HTTP `https://nws.caseyjhand.com/mcp` ; npm `@cyanheads/nws-weather-mcp-server` 0.13.0 | aucune | Apache-2.0 ; NWS/NOAA domaine public (US) | 10 : `nws_get_forecast`, `nws_search_alerts`, `nws_get_alert`, `nws_get_alert_counts`, `nws_get_observations`, `nws_get_observation_history`, `nws_find_stations`, `nws_list_alert_types`, `nws_get_office_discussion`, `nws_get_zone_forecast` | HTTP 200, 273 ms, 10 outils | alertes météo US avec zones |
| openstreetmap-mcp-server | cyanheads (caseyjhand) | géographie, cartographie | HTTP `https://openstreetmap.caseyjhand.com/mcp` ; npm `@cyanheads/openstreetmap-mcp-server` 0.7.4 | aucune | Apache-2.0 ; OSM ODbL 1.0 ; politiques Nominatim/Overpass | 6 : `openstreetmap_search_places`, `openstreetmap_reverse_geocode`, `openstreetmap_lookup_objects`, `openstreetmap_query_nearby`, `openstreetmap_query_bbox`, `openstreetmap_query_raw` | HTTP 200, 128 ms, 6 outils | géocodage et Overpass, même socle qu'ATLAS |
| noaa-climate-mcp-server | cyanheads (caseyjhand) | météo, données ouvertes | HTTP `https://noaa-climate.caseyjhand.com/mcp` ; npm `@cyanheads/noaa-climate-mcp-server` 0.9.1 | aucune à la liste ; jeton CDO possible à l'appel | Apache-2.0 ; NOAA domaine public | 11 : `noaa_climate_find_stations`, `noaa_climate_fetch_data`, `noaa_climate_get_normals`, `noaa_climate_search_storm_events`, `noaa_climate_get_billion_dollar_disasters`… | HTTP 200, 255 ms, 11 outils | historique climat, normales, catastrophes |
| eurostat-mcp-server | cyanheads (caseyjhand) | données ouvertes, entreprises | HTTP `https://eurostat.caseyjhand.com/mcp` ; npm `@cyanheads/eurostat-mcp-server` 0.11.5 | aucune | Apache-2.0 ; Eurostat CC BY 4.0 | 8 : `eurostat_search_datasets`, `eurostat_browse_themes`, `eurostat_get_dataset_info`, `eurostat_get_dimension_values`, `eurostat_query_dataset`, `eurostat_download_dataset`, `eurostat_dataframe_describe`, `eurostat_dataframe_query` | HTTP 200, 251 ms, 8 outils | séries européennes par région NUTS |
| worldbank-mcp-server | cyanheads (caseyjhand) | données ouvertes | HTTP `https://worldbank.caseyjhand.com/mcp` ; npm `@cyanheads/worldbank-mcp-server` 0.6.3 | aucune | Apache-2.0 ; Banque mondiale CC BY 4.0 | 9 : `worldbank_list_topics`, `worldbank_list_sources`, `worldbank_list_countries`, `worldbank_get_country`, `worldbank_search_indicators`, `worldbank_get_indicator`, `worldbank_get_data`, `worldbank_get_poverty`, `worldbank_search_projects` | HTTP 200, 330 ms, 9 outils | indicateurs pays, pauvreté, projets |
| data.gouv.fr MCP | data.gouv.fr / DINUM (officiel) | données ouvertes | HTTP `https://mcp.data.gouv.fr/mcp` | aucune, lecture seule | MIT ; données Licence Ouverte / Etalab 2.0 | 10 : `search_datasets`, `search_organizations`, `search_dataservices`, `get_dataservice_info`, `get_dataservice_openapi_spec`, `query_resource_data`, `get_dataset_info`, `list_dataset_resources`, `get_resource_info`, `get_metrics` | HTTP 200, 331 ms, 10 outils | jeux de données français requêtables |
| StatsMCP | Stats-MCP (statsmcp.dev) | données ouvertes | HTTP `https://statsmcp.dev/mcp` | aucune | MIT ; licences des offices statistiques | 4 : `list_countries`, `search_tables`, `get_table_metadata`, `query_table` | HTTP 200, 286 ms, 4 outils | un guichet pour les offices statistiques |
| france-data-mcp | cturkieh (communautaire) | entreprises, géographie, données ouvertes | HTTP `https://france-data-mcp.vercel.app/mcp` | aucune | non vérifiée ; données INSEE/SIRENE/FINESS/RPPS publiques | 37 : `geocode_adresse`, `reverse_geocode`, `autocomplete_commune`, `entreprise_by_siren`, `etablissement_by_siret`, `entreprises_in_radius`, `population`, `profil_iris`, `etablissements_finess_in_radius`, `professionnels_rpps_in_radius`, `dynamique_immobiliere`, `cout_foncier`… | HTTP 200, 141 ms, 37 outils | entreprises, santé et immobilier français |
| Google Maps Grounding Lite | Google Maps Platform | cartographie, géographie, météo | HTTP `https://mapstools.googleapis.com/mcp` | clé Google ou OAuth pour les appels ; liste lisible sans clé | conditions Google Maps, facturation au projet | 6 : `search_places`, `lookup_weather`, `compute_routes`, `search_along_route`, `resolve_names`, `resolve_maps_urls` | HTTP 200, 48 ms, 6 outils sans clé ; appels payants | lieux et itinéraires si clé Google fournie |
| Statsnet MCP | Statsnet | entreprises | HTTP `https://statsnet.co/mcp` | aucune pour `search_companies`/`get_company` limités ; clé pour plus | propriétaire ; registres publics | 4 : `search_companies`, `get_company`, `request_access`, `verify_access` | HTTP 200, 162 ms, 4 outils | fiches d'entreprises mondiales, plan gratuit |
| Microsoft Learn MCP | Microsoft | recherche | HTTP `https://learn.microsoft.com/api/mcp` | aucune | documentation Microsoft | 3 : `microsoft_docs_search`, `microsoft_docs_fetch`, `microsoft_code_sample_search` | HTTP 200, 159 ms, 3 outils | docs Microsoft ; faible intérêt ici |
| AWS Knowledge MCP | AWS | recherche | HTTP `https://knowledge-mcp.global.api.aws` | aucune (débit limité) | documentation AWS | 5 : `aws___search_documentation`, `aws___read_documentation`, `aws___list_regions`, `aws___get_regional_availability`, `aws___retrieve_skill` | HTTP 200, 48 ms, 5 outils | docs AWS ; faible intérêt ici |
| Hugging Face MCP | Hugging Face | recherche, données | HTTP `https://huggingface.co/mcp` | compte / OAuth (liste publique) | propriétaire ; modèles sous licences propres | 3 : `hf_whoami`, `hub_repo_details`, `hf_fs` | HTTP 200, 27 ms, 3 outils ; usage réel avec compte | modèles et jeux de données |
| EU & Nordic Open Data MCP | npm `eu-nordic-open-data-mcp` 0.2.2 | données ouvertes, entreprises, transports | stdio (`npx -y eu-nordic-open-data-mcp`) | aucune (clé Fingrid optionnelle) | MIT ; TED, VIES, ECB, GLEIF, FMI, Digitraffic, PRH, BRREG | **52** : `ted_search_tenders`, `ecb_fx_rates`, `gleif_lei_lookup`, `gleif_ownership_chain`, `prh_company_lookup`, `brreg_company_lookup`, `fmi_active_alerts`, `fmi_sea_level_observations`, `digitraffic_port_calls`, `digitraffic_port_congestion_summary`, `vies_validate_vat_batch`, `eu_sanctions_screen`… | poignée de main stdio OK, 52 outils, exit 0 | entreprises nordiques, marchés publics,alertes, ports |
| @aborruso/ckan-mcp-server | ondata (aborruso) 0.4.150 | données ouvertes | stdio (`npx -y @aborruso/ckan-mcp-server`) | aucune | MIT ; portails CKAN | 20 : `ckan_package_search`, `ckan_find_relevant_datasets`, `ckan_package_show`, `ckan_list_resources`, `ckan_organization_list`, `ckan_datastore_search`, `ckan_datastore_search_sql`, `ckan_find_portals`, `sparql_query`… | poignée de main stdio OK, 20 outils, exit 0 | n'importe quel portail CKAN, aligné sur les 20 couches CKAN d'ATLAS |
| geocode-mcp | npm `geocode-mcp` 1.0.3 | géographie | stdio (`npx -y geocode-mcp`) | aucune | MIT ; OSM ODbL / Nominatim | 4 : `geocode`, `reverse_geocode`, `search_places`, `distance_between` | poignée de main stdio OK, 4 outils, exit 0 (installe `mcp` Python) | géocodage libre local |
| MongoDB MCP Server | MongoDB 3.5.0 | bases | stdio (`npx -y mongodb-mcp-server --readOnly`) | chaîne de connexion ou compte Atlas | Apache-2.0 | 18 : `find`, `aggregate`, `list-databases`, `list-collections`, `collection-schema`, `collection-indexes`, `explain`, `count`, `db-stats`… | poignée de main stdio OK, 18 outils, exit 0 | inspection Mongo en lecture seule |
| @modelcontextprotocol/server-postgres | MCP (archivé) 0.6.2 | bases | stdio (`npx -y @modelcontextprotocol/server-postgres <url>`) | URL PostgreSQL | MIT ; **paquet archivé, non maintenu** | 1 : `query` | poignée de main stdio OK, 1 outil, exit 0 | PostgreSQL local, à remplacer par un serveur maintenu |

## 3. Refusés au relevé (9) et pourquoi

| Serveur | Éditeur | URL / paquet | Code observé | Raison |
| --- | --- | --- | --- | --- |
| Mapbox MCP | Mapbox | `https://mcp.mapbox.com/mcp` | HTTP 401, 21 ms | `Bearer token required` ; OAuth Mapbox obligatoire |
| Supabase MCP | Supabase | `https://mcp.supabase.com/mcp` | HTTP 401, 30 ms | `No access token provided` ; OAuth + projet |
| Neon MCP | Neon | `https://mcp.neon.tech/mcp` | HTTP 401, 186 ms | `invalid_token`, `No authorization provided` |
| Cloudflare MCP | Cloudflare | `https://mcp.cloudflare.com/mcp` | HTTP 401, 39 ms | OAuth Cloudflare obligatoire |
| GitHub MCP distant | GitHub | `https://api.githubcopilot.com/mcp/` | HTTP 401, 114 ms | `missing required Authorization header` (PAT/OAuth) |
| Global Database MCP | Global Database | `https://mcp.globaldatabase.com/mcp` | HTTP 401, 309 ms | `invalid_token` ; clé/Compte payant |
| TerraLab MCP | TerraLab | `https://mcp.terra-lab.ai/mcp` | HTTP 401, 141 ms | connexion navigateur OAuth obligatoire |
| Tavily MCP | Tavily | `https://mcp.tavily.com/mcp` | HTTP 401, 15 ms | clé/OAuth requis (le gratuit annoncé n'a pas répondu ici) |
| postgres-mcp | npm `postgres-mcp` 1.0.4 | stdio | exit 2 | `npx postgres-mcp` : `Syntax error: "(" unexpected` sur le script bin ; paquet non utilisable ici |

Également mesurés hors recensement : `mcp.terra-lab.ai` seul refus OAuth,
`https://mystreetdata.com/api/mcp` HTTP 502, `https://lake-level-mcp.lipmichal.workers.dev/mcp`
HTTP 404 (adresses annoncées non joignables le 15/12/2026). Ils ne sont pas comptés
dans les 36.

## 4. Ce que Jules doit connecter dans Freebuff

Un serveur MCP se branche **côté outil** (clients MCP de Freebuff / Claude / Codex),
**pas dans le site** : ATLAS n'a aucun client MCP dans le navigateur. Les serveurs
`stdio` (npm) ne s'ajoutent pas comme URL distante : ils demandent une installation
locale (`npx -y …`) par un agent ou par Jules, sur une machine qui a Node 24.

### Sans clé ni compte — à connecter tel quel (Streamable HTTP)

| Priorité | Serveur | URL | Ce que ça apporte tout de suite |
| --- | --- | --- | --- |
| 1 | data.gouv.fr MCP | `https://mcp.data.gouv.fr/mcp` | jeux de données, ressources tabulaires, API françaises |
| 2 | openstreetmap-mcp-server | `https://openstreetmap.caseyjhand.com/mcp` | géocodage, Overpass, POI |
| 3 | open-meteo-mcp-server | `https://open-meteo.caseyjhand.com/mcp` | prévisions, crues, air, marine, archives |
| 4 | nws-weather-mcp-server | `https://nws.caseyjhand.com/mcp` | alertes et prévisions US |
| 5 | france-data-mcp | `https://france-data-mcp.vercel.app/mcp` | entreprises SIREN/SIRET, santé, immobilier France (serveur communautaire, licence non vérifiée) |
| 6 | eurostat-mcp-server | `https://eurostat.caseyjhand.com/mcp` | séries européennes NUTS |
| 7 | worldbank-mcp-server | `https://worldbank.caseyjhand.com/mcp` | indicateurs mondiaux |
| 8 | InfraNode | `https://mcp.infranode.dev/mcp` | villes allemandes : air, météo, transports, POI |
| 9 | StatsMCP | `https://statsmcp.dev/mcp` | offices statistiques nationaux |
| 10 | Exa MCP | `https://mcp.exa.ai/mcp` | recherche web + lecture de pages |
| 11 | DeepWiki MCP | `https://mcp.deepwiki.com/mcp` | comprendre un dépôt public |
| 12 | Parallel MCP | `https://mcp.parallel.ai/mcp` | recherche web de secours |
| 13 | Context7 | `https://mcp.context7.com/mcp` | documentation des bibliothèques |
| 14 | noaa-climate-mcp-server | `https://noaa-climate.caseyjhand.com/mcp` | historique climat US (jeton CDO possible à l'appel) |
| 15 | Statsnet | `https://statsnet.co/mcp` | fiches d'entreprises, usage gratuit limité |

Optionnels : Firecrawl (`https://mcp.firecrawl.dev/v2/mcp`, 3 outils), Callejear
(`https://callejear.de/api/mcp`), Microsoft Learn, AWS Knowledge.

### Avec compte ou clé — à connecter seulement si le compte existe

- Mapbox (`https://mcp.mapbox.com/mcp`, OAuth), GitHub (`https://api.githubcopilot.com/mcp/`, PAT/OAuth),
  Supabase (`https://mcp.supabase.com/mcp`, OAuth), Neon (`https://mcp.neon.tech/mcp`, OAuth),
  Cloudflare (`https://mcp.cloudflare.com/mcp`, OAuth), Global Database (clé payante),
  TerraLab (OAuth), Google Maps (`https://mapstools.googleapis.com/mcp`, clé facturée),
  Hugging Face (`https://huggingface.co/mcp`, OAuth), Geloky (clé, payant à l'appel).
- **Ne jamais coller une clé dans le dépôt ou dans le chat** : la mettre dans les
  Secrets du projet ou dans les réglages du client MCP.

### Local (stdio) — pour les agents, pas pour Freebuff en URL

`sextant-3d` est déjà déclaré dans `.mcp.json` du dépôt. Les autres serveurs stdio
testés (`eu-nordic-open-data-mcp`, `@aborruso/ckan-mcp-server`, `geocode-mcp`,
`mongodb-mcp-server`, `@modelcontextprotocol/server-postgres`) se lancent par
`npx -y …` si un agent doit les utiliser.

## 5. Verdict

- **27 joignables** : 20 en HTTP sans clé, 1 en HTTP avec clé pour les appels
  (Google Maps, liste lisible sans clé), 1 en HTTP avec compte (Hugging Face) et
  5 en stdio avec poignée de main réelle.
- **9 refusés** : 7 pour authentification obligatoire (401 : Mapbox, Supabase, Neon,
  Cloudflare, GitHub, Global Database, TerraLab), 1 pour clé manquante (Tavily 401),
  1 paquet npm cassé (`postgres-mcp`, exit 2). Le paquet `server-postgres` répond
  mais est archivé.
- Les 36 fiches structurées (outils, code, latence, licence, verdict) sont dans
  `mcp.json` ; les journaux bruts dans `remote-probe.json` et `remote-probe.log`.
