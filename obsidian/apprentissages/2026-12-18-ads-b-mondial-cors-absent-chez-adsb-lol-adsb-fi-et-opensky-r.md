---
date: 2026-12-18
session: "9e47b142c18031e83ab59478"
sujet: "ADS-B mondial : CORS absent chez adsb.lol, adsb.fi et OpenSky, relais Worker obligatoire"
type: fait_verifie
notes: "[[volumes/vol-01/00-index]]"
source: "node scripts/probe-atlas-live.mjs — 18/12/2026 09:31 UTC ; commit étape 2"
statut: apprentissage
---

# ADS-B mondial : CORS absent chez adsb.lol, adsb.fi et OpenSky, relais Worker obligatoire

Mesure du 18/12/2026 : adsb.lol et adsb.fi répondent 200 sans en-tête Access-Control-Allow-Origin ; OpenSky limite CORS à https://opensky-network.org ; airplanes.live répond 403 Missing or invalid API key. Le navigateur passe donc par /api/atlas/live/adsb (relais allowlisté) : OpenSky monde à zoom < 2.5, tuiles adsb.lol/adsb.fi 250 NM autour de la vue à zoom >= 2.5.
