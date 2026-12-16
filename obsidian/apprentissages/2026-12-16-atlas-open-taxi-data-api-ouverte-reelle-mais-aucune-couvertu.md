---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — Open Taxi Data : API ouverte réelle mais aucune couverture France"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/site-worker.mjs (relaisTaxis), public/atlas/place-sheet.js (parseTaxiGeoJson, fetchTaxisLive), mesure nbval taxis-opentaxi 100/100 (4404 features)"
statut: apprentissage
---

# ATLAS — Open Taxi Data : API ouverte réelle mais aucune couverture France

Open Taxi Data (https://opentaxidata.org/v1/taxis?availability=all&bbox=w,s,e,n, CORS *) est une vraie API GeoJSON ouverte sans clé. Son registre compte 4 sources (Hong Kong ×2, Singapour, Italie/Merano) ; la bbox Lyon/LFLL renvoie 0 feature et 0 source, la requête globale ~4094 à 4404 features. Le relais Worker /api/atlas/roads?kind=taxis transmet bbox, features, sources et un registre global mis en cache 30 min quand la zone est vide. La fiche affiche le blocage chiffré « 0 taxi dans 30 km · 0 source couvrant la zone sur 4 source(s) au registre Open Taxi Data (...) » et ne simule aucune position.
