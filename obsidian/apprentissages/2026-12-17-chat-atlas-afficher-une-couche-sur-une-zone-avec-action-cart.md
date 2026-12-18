---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "Chat ATLAS : afficher une couche sur une zone avec action carte et tranche agrégée"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
statut: apprentissage
---

# Chat ATLAS : afficher une couche sur une zone avec action carte et tranche agrégée

Pour qu’une demande du type « affiche les routes du département des Landes » ou « affiche les entreprises des Landes » charge vraiment la couche sur la carte :
- `atlas_wfs_zone` et `atlas_zone_flux` lisent une seule tranche bornée agrégée (curseur ; WFS : 4 pages GetFeature + découverte ≤ 9 sous-requêtes ; zone-flux : startPage/startIndex + slicePages) et renvoient compteurs, bornes, cellules et curseur, jamais les géométries brutes.
- Les outils renvoient directement une action carte `{type:"map", action:"frameZone", layerId:<id réel>, bbox, lat, lon, zoom, label}` ; le front cadre la zone puis charge la couche complète via son adaptateur existant. Ne pas rappeler `atlas_map` pour la même action : le SSE déduplique les actions identiques et les rechargements d’une couche déjà cadrée.
- Résoudre un département par son nom officiel via geo.api.gouv.fr (`/departements?nom=…` + `/departements/{code}/communes`) plutôt que par géocodage d’adresse : Landes (40) bbox [-1.4817,43.5003,0.0943,44.4876], Oise (60) bbox [1.7043,49.0709,3.1395,49.7555] (le nom Oise évite Val-d’Oise par correspondance exacte).
- Preuve locale réelle des routes et outils (LLM scripté, pas Token Harbor réel) : Landes routes 9 appels réseau, 20 000 objets lus sur 352 716, curseur 20 000/71 pages, action unique ; Oise routes 7 appels, 20 000/246 143 ; entreprises Landes 12 appels, 100/10 000, 16 cellules. `TOKENHARBOR_API_KEY` absente de l’environnement local : la preuve Token Harbor réelle reste à reconfirmer en ligne.
- Tests : `tests/atlas-etape44-chat-agent-charge-les-routes.test.mjs`.
