---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — OpenSky : délai relais 12 s rendu en 504 chiffré, front 20 s, 429 affiché et avions dessinés"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js ; scripts/site-worker.mjs ; tests/atlas-worker-flux.test.mjs ; recette navigateur 2026-12-16"
statut: apprentissage
---

# ATLAS — OpenSky : délai relais 12 s rendu en 504 chiffré, front 20 s, 429 affiché et avions dessinés

Le relais Worker /api/atlas/air limite OpenSky à 12 s et renvoie un JSON 504 structuré {error: amont_delai, reason: « délai dépassé après 12 s — amont sans réponse »} au lieu d’un 502 texte ; un 429 renvoie retryAfterSeconds. Le front attend 20 s (> relais) pour lire ce JSON et mappe AbortError en « délai dépassé après N s ». Les aéronefs en vol sont dessinés via ATLAS_LIVE.setExternal(place-sheet-aircraft). Recette locale Lyon-Saint-Exupéry (LFLL/LYS) : states/all 4 aéronefs dans 40 km, 2 en vol dessinés (EJU78EL, TAP945), 2 au sol ; flights 429 affiché « HTTP 429 — quota amont épuisé — réessayer après 78339 s » ; capteurs 170 situations lues/135 actives/0 dans 30 km, taxi 2 flux sur 20 jeux aucun format branché, Waze 0 sur 820 jeux. nbval opensky-etats 100/100, opensky-departs-arrivees 0/0 bloqué 429 (quota anonyme épuisé).
