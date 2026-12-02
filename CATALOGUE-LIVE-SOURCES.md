# Catalogue des sources live — pointeur unique

**Un seul catalogue existe désormais**, dans l'application :

| Contenu | Fichier de référence |
|---|---|
| Flux live (1 135 lignes, 1 133 confirmées) | [`sextant/src/live/sources.json`](sextant/src/live/sources.json) |
| Capteurs citoyens (10 000 boîtes, graine compacte générée) | [`sextant/src/live/citizenSensors.json`](sextant/src/live/citizenSensors.json) |
| Projection, familles, protocoles, recherche | [`sextant/src/live/registry.mjs`](sextant/src/live/registry.mjs) |
| Couches-monde (5 groupes, dont les capteurs) | [`sextant/src/live/sourceGroups.json`](sextant/src/live/sourceGroups.json) |
| Collecte (HTTP, GeoJSON, SSE, WS, GTFS-RT, GBFS, openSenseMap) | [`sextant/src/live/adapters.mjs`](sextant/src/live/adapters.mjs) |
| Import reproductible de la graine | [`sextant/scripts/ingest-opensensemap.mjs`](sextant/scripts/ingest-opensensemap.mjs) |

Le total servi par l'application est **11 135 sources live** : 1 135 flux issus des
catalogues GBFS, GTFS-RT et open data, plus **10 000 capteurs citoyens
openSenseMap** rassemblés dans une seule couche monde (`live-air-sensors`,
échantillon tournant de 240 capteurs). Les 10 000 entrées sont dérivées de la
graine compacte : aucun identifiant n'est codé en dur dans le code.

Les anciens fichiers `catalogue_live_sources.json`, `generate_catalogue.py` et
`probe_sources.py` (une seconde liste de 113 sources, divergente) ont été
supprimés ; la méthode de sondage reste décrite dans
[`sextant/docs/LIVE-SOURCES.md`](sextant/docs/LIVE-SOURCES.md).
