---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — fiche aérien et routier : stationinfo, OpenSky, Bison Futé DATEX II et quota 429"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js ; scripts/site-worker.mjs ; scripts/place-nbval.mjs ; recette CDG 2026-12-16"
statut: apprentissage
---

# ATLAS — fiche aérien et routier : stationinfo, OpenSky, Bison Futé DATEX II et quota 429

Fiche aérien et routier livrée dans public/atlas/place-sheet.js (routes /api/atlas/air et /api/atlas/roads du Worker). Aéroport : preuve par termes ou codes OACI/IATA (attributs, Wikidata P239/P238), stationinfo aviationweather.gov (bbox) pour les aéroports proches (rayon 25 km) et le code OACI de repli, OpenSky states/all?extended=1 (catégorie ADS-B 8 = hélicoptère) et flights/departure|arrival sur 6 h. Recette CDG : 52 départs et 22 arrivées lus avant épuisement du quota, 24 aéronefs dans 40 km, 0 hélicoptère sur 24, 6 évènements routiers actifs dans 30 km, clic aéroport proche LFPG/CDG ouvre la fiche. Routier : découverte dans transport.data.gouv.fr/api/datasets (2 jeux : circulation temps réel et évènements routiers ; 820 jeux examinés), QTV-DIR XML 1203-1362 siteMeasurements, refDir.csv 1207 lignes dont 736 localisées par Lambert-93, content.xml 166 situations dont 136 actives au 16/12/2026. Taxi/Waze : blocage chiffré nommé (2 flux temps réel taxi/VTC non branchables sur 20 jeux ; 0 jeu Waze sur 820), aucune simulation. nbval 100/100 : aviation-stations (312), opensky-etats (205), bison-qtv-capteurs (556), bison-evenements-routiers (166). Limite mesurée : OpenSky anonyme a renvoyé HTTP 429 avec x-rate-limit-retry-after-seconds=81347 (puis 81106) ; le relais rend 429 avec ce délai, la fiche affiche le blocage chiffré ; opensky-departs-arrivees reste 0/100 tant que le quota partagé n'est pas réinitialisé.
