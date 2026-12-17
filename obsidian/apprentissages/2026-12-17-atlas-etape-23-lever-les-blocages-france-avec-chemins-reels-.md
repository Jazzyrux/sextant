---
date: 2026-12-17
session: "chat étape 23 ATLAS 2026-12-17"
sujet: "ATLAS étape 23 : lever les blocages France avec chemins réels et précalcul qualité"
type: fait_verifie
notes: "[[INDEX]]"
source: "étape 23 ATLAS — /api/atlas/simulation-qualite, échantillon 1000 graine 20261217, docs/ATLAS-SIMULATIONS.md, src/layers/franceIgn/zoneBusiness.js"
statut: apprentissage
---

# ATLAS étape 23 : lever les blocages France avec chemins réels et précalcul qualité

Les couches France qui bloquaient (entreprises, population, permis, dvf, cadastre) ont des chemins réels : entreprises bascule /near_point vers /search départemental au-delà de 50 km (budgets 120/200 pages, retry et cache stale) ; population bascule Melodi vers geo.api.gouv.fr/communes?codeDepartement ; permis lit le CSV DiDo départemental filtré (plafonds 200 000 lignes et 512 Mo) et protège le géocodage absent ; dvf lit le CSV.gz départemental et bloque explicitement si le département n’est pas publié (57/67/68) ; cadastre agrège les parcelles par commune. Le WFS ne plafonne plus à 250 objets ni 160 Mio (flux feature par feature, 18 pages). L’échantillon qualité 1000 (graine 20261217) passe de 406 résultats réels/594 bloqués/0 erreur à 912 réels/88 bloqués/0 erreur, et la route simulation-qualite sert un snapshot précalculé en moins d’une seconde (refresh=1 recalcule). Piège mesuré : les appels en rafale à geo.api/data.gouv déclenchent un blocage réseau temporaire d’OVH (10 à 20 min, redirection sorry.data.gouv.fr) ; sérialiser avec throttle, sauvegarder chaque cas en JSONL et reprendre, sans relancer les cas déjà acquis.
