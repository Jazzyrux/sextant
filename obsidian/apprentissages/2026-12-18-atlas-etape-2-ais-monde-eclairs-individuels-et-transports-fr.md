---
date: 2026-12-18
session: "9e47b142c18031e83ab59478"
sujet: "ATLAS étape 2 : AIS monde, éclairs individuels et transports France par sources ouvertes CORS"
type: fait_verifie
notes: "[[volumes/vol-01/00-index]]"
source: "node scripts/probe-atlas-live.mjs — 18/12/2026 09:31 UTC ; tests tests/atlas-live-world.test.mjs 11/11"
statut: apprentissage
---

# ATLAS étape 2 : AIS monde, éclairs individuels et transports France par sources ouvertes CORS

Open Waters AIS /v1/vessels (CORS *, boîtes <= 100°², 213 navires Manche mesurés) remplace la limite Finlande pour l’AIS monde. LibreWXR /v2/lightning (CORS *, 1 758 éclairs individuels mesurés) ajoute les impacts GOES GLM / Meteosat LI. Les positions GTFS-RT VehiclePosition françaises sont découvertes sur transport.data.gouv.fr et décodées par ATLAS_PLACE_SHEET.decodeGtfsRt (TBM 421, RLV 7 mesurés) ; aucune position estimée.
