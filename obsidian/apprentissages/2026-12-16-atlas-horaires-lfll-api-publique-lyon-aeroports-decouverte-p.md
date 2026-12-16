---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — horaires LFLL : API publique Lyon Aéroports découverte par Wikidata, open data 401"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/site-worker.mjs (relaisFlights, normalizeScheduleRow), public/atlas/place-sheet.js (loadAirportLive), mesure nbval lyon-aeroport-vols 100/100 (218 vols)"
statut: apprentissage
---

# ATLAS — horaires LFLL : API publique Lyon Aéroports découverte par Wikidata, open data 401

Le jeu open data Grand Lyon/data.gouv des vols LFLL renvoie HTTP 401 (« Informations d’authentification non fournies »). La source retenue est l’API publique du site officiel https://www.lyonaeroports.com/api/flights/list?direction=D|A (HTTP 200 ~2,5 s, 108 départs et 110 arrivées mesurés le 16/12/2026, sans clé). Le site est découvert dynamiquement via Wikidata P856 (Q1547) puis transmis au Worker, qui n’accepte que les hôtes www.lyonaeroports.com/lyonaeroports.com. Budget site 7 s, budget total 10 s, repli OpenSky limité à 4 s (429 quota anonyme / 504 mesurés). La fiche affiche les horaires planifiés heure de Paris, statut, retard, compagnie, ville, terminal et porte, et filtre une fenêtre de 6 h autour de maintenant.
