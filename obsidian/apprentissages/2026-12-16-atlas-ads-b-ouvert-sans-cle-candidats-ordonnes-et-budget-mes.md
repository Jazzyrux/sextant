---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — ADS-B ouvert sans clé : candidats ordonnés et budget mesuré"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/site-worker.mjs (relaisAdsb, ADSB_CANDIDATES), public/atlas/place-sheet.js (fetchAdsbStates), mesure nbval adsb-etats 100/100"
statut: apprentissage
---

# ATLAS — ADS-B ouvert sans clé : candidats ordonnés et budget mesuré

Le relais Worker essaie adsb.lol, puis adsb.fi, puis airplanes.live (timeout 3 s par candidat, budget total 9 s). Mesures réelles 16/12/2026 : adsb.lol ~583–674 ms, adsb.fi ~220–259 ms, airplanes.live HTTP 403 « Missing or invalid API key » (gardé en dernier candidat). Le rayon km est converti en nm par ceil(km/1.852) : LFLL 40 km = 22 nm. Autour de LFLL, 9 aéronefs lus, 8 dans 40 km (4 au sol, 4 en vol) ; catégorie ADS-B A1..A7 convertie en catégorie OpenSky, A7 = hélicoptère (catégorie 8). La fiche ne contient aucune URL ADS-B en dur : elle appelle /api/atlas/air?kind=adsb&op=states et affiche le candidat gagnant et les tentatives chiffrées.
