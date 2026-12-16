---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — ADS-B : cache Worker 45 s, registre serveur de 7 sources, quarantaine 180 s et dernier état connu"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "commit e28bbc84 (scripts/site-worker.mjs, public/atlas/place-sheet.js, scripts/place-nbval.mjs), mesures réelles 16/12/2026 et nbval adsb-etats 100/100 (population 656)"
statut: apprentissage
---

# ATLAS — ADS-B : cache Worker 45 s, registre serveur de 7 sources, quarantaine 180 s et dernier état connu

Le registre serveur ordonne 7 sources ADS-B : adsb.lol, adsb.fi, AvioADSB, OpenSky Network, planedata.io, airplanes.live et ADS-B One ; délais 1 à 1,5 s par source et budget 8 s. Mesures réelles répétées le 16/12/2026 : adsb.lol, adsb.fi, AvioADSB (1 requête/10 s, format /v1/point) et OpenSky states anonyme répondent 200 ; planedata.io /api/states/all répond 200 mais renvoie un instantané mondial de 1,8 Mo filtré côté Worker par bbox ; airplanes.live et api.adsb.one répondent 403 ; adsbexchange répond 402/403 payant sans accès gratuit, donc non retenu. Aucune clé OpenSky n'existe dans le coffre ni dans l'environnement local ; le relais utilise OAuth client_credentials seulement si OPENSKY_CLIENT_ID/OPENSKY_CLIENT_SECRET existent. Cache Worker 45 s par zone arrondie à 0,02° avec déduplication des requêtes simultanées, quarantaine 180 s sur 429/403, dernier succès conservé 24 h et renvoyé en 200 stale avec ageSeconds et diagnostic des sources (dernier code HTTP, heure du dernier succès). Côté fiche, reprise sur 429/403 avec attentes croissantes 300 ms puis 700 ms, cache local du navigateur en dernier recours, compteur nombre d'aéronefs, âge des positions, source retenue et liste des sources avec code HTTP et dernier succès. LFLL, 3 chargements consécutifs : 8 aéronefs dans 40 km, 6 avions en vol dessinés à chaque fois, source adsb.lol, âge 0 s puis 22 s puis 44 s depuis le cache serveur. ADS-B ajouté au-dessus des gares (rayon 20 km, même couche place-sheet-aircraft).
