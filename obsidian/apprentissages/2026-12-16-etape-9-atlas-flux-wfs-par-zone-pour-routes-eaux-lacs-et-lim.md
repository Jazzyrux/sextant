---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Étape 9 ATLAS : flux WFS par zone pour routes, eaux, lacs et limites France"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "node --test tests/atlas-etape9-flux-wfs.test.mjs ; npm run lint:atlas ; npm run check:boundaries ; npm run build ; node mcp/sextant-3d/apprentissages-index.mjs --check"
statut: apprentissage
---

# Étape 9 ATLAS : flux WFS par zone pour routes, eaux, lacs et limites France

Le WFS data.geopf.fr/ows sert les 4 couches par zone visible (bbox + zoom), sans télécharger ni versionner les jeux entiers. Découverte GetCapabilities réelle : BDTOPO_V3:cours_d_eau (155 748), BDTOPO_V3:surface_hydrographique (992 259), BDTOPO_V3:troncon_de_route (20 569 083), LIMITES_ADMINISTRATIVES_EXPRESS.LATEST:departement (101, MultiPolygon dessiné en lignes complètes asLines car aucune couche linéaire administrative actuelle distincte) ; CRS urn:ogc:def:crs:EPSG::4326, outputFormat application/json, CountDefault=5000, GetCapabilities 5 537 478 o / 2 053 ms / 885 FeatureType. Aucun typeName en dur : sélection par titres/édition, DescribeFeatureType pour propertyName+geometrie, resultType=hits pour le total. Pagination complète sans troncature ; plafonds explicites 100 000 objets / 100 pages / 64 Mo = WfsFluxError chiffrée (objectsRead, matched, request, responseStatus, response, bytes, latencyMs, pages, limit). Cache court par zone TTL 5 min, 24 entrées LRU, hit 0 ms ; HTTP max-age=60. Repli local rivers/lakes filtré bbox sans coupe ; roads/limites = 503 chiffré. Mesures zones : cours d eau 16 obj/925 382 o/352 ms ; lacs 134/299 383 o/231 ms ; routes 38/25 804 o/247 ms ; limites 14/4 164 852 o/746 ms. Route réelle waterways Paris : 2 objets, 1 page, 686 763 o, 266 ms. Test nbval 100/100 × 4 couches (400 tirages) prouve lignes/anneaux complets et jamais un point ; test prouve une seule page utile pour la zone. Docs docs/france/FLUX-WFS.md ; fichiers france-waterways/lakes/roads absents et ignorés.
