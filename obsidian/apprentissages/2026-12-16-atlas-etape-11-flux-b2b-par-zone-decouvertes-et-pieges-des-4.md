---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS étape 11 — flux B2B par zone : découvertes et pièges des 4 APIs"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "docs/france/FLUX-ZONE-B2B.md ; node --test tests/atlas-etape11-zone-business.test.mjs (8/8) ; mesures live 2026-12-16"
statut: apprentissage
---

# ATLAS étape 11 — flux B2B par zone : découvertes et pièges des 4 APIs

Flux par zone branchés dans zoneBusiness.js + zoneFlux.js : entreprises (dataservices recherche entreprises -> openapi.json -> /near_point ; référentiel NAF 732 catégories via datasets codes NAF INSEE ; effectif filtré côté client car /near_point l ignore ; rayon max 50 km, 25/page, 100 matching), population (dataservices melodi -> catalog/all -> DS_POPULATIONS_REFERENCE 2023 -> PMUN dérivé par /MUN/ ; une requête Melodi par commune GEO=COM-code, multi-communes 400), permis (datasets SDES -> DiDo métadonnées /datafiles/{rid} puis /rows?millesime&page&pageSize=100&COMM=eq:code ; jamais /csv 275 Mo ; pageSize max 100 ; géocodage adresses via Géoplateforme search ; plafond maxGeocode), géocodage/itinéraire/matrice (dataservices geocodage et itineraire -> getcapabilities ; op search /search? ; itinéraire réel /navigation/itineraire trouvé dans la documentation car /route? annoncé par capabilities renvoie 404 ; matrice par paires, 6 points max). Mesures live 16/12/2026 : entreprises 2 obj/1 page/15637 o/215 ms ; population 9 obj/9 pages/7649 o/1779 ms ; permis 4 obj/7 lus/2 pages/35531 o/8640 ms ; géocodage 1 page/601 o/166 ms ; itinéraire 2618 m 575,5 s/1 page/11626 o/595 ms ; matrice 2 paires/25432 o/1767 ms ; nbval 300/300 verts, 94/94 tests. Doc docs/france/FLUX-ZONE-B2B.md. Test commande : node --test tests/atlas-etape11-zone-business.test.mjs (8/8).
