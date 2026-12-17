---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "Étape 31 — DVF 57/67/68/976 nommé et BOAMP Haute-Marne réparé"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "docs/france/DVF.md ; docs/ATLAS-SIMULATIONS.md ; relevé qualité 1000 graine 20261217"
statut: apprentissage
---

# Étape 31 — DVF 57/67/68/976 nommé et BOAMP Haute-Marne réparé

Relevé 1 000 cas (graine 20261217) après étape 31 : 980 réels / 20 bloqués / 0 erreur (98,0 %), contre 979 / 21 / 0 à l’étape 30. Métropole 698/704, DOM 106/114, étranger 176/182. Rapport généré le 2026-12-17T20:31:23.692Z, embarqué dans src/layers/atlas/simulationQualiteSnapshot.js.
BOAMP Haute-Marne (ATL-01476) : la bbox départementale était un carré fixe de ±0,35° autour de Chaumont (nord 48,4465), alors que l’unique point BOAMP du dept 52 est à Saint-Dizier (48,6319, 4,9399). Correction dans scripts/atlas-simulation.mjs : pour un département et une recette avec couches zonales (recipe.zones non vide), bbox calculée depuis les centres de toutes les communes via geo.api.gouv.fr/departements/{code}/communes (marge 0,01°, cache, repli chef-lieu). La bbox 52 devient [4.7062,47.6023,5.8643,48.6736] et couvre Saint-Dizier ; ATL-01476 répond 200 resultat score 100, 0 blocage.
Piège vérifié : la bbox départementale large ne doit pas être appliquée aux recettes DVF/permis, car le rectangle inclut des communes des départements voisins publiés (ATL-07351 Bas-Rhin et ATL-02341 Moselle lisaient ainsi la Meurthe-et-Moselle 54). Le drapeau bboxDepartementale est donc réservé aux recettes avec zones ; après recalcul, ATL-07351 redevient bloqué DVF et ATL-00715 repasse resultat.
DVF 57/67/68/976 : aucune source officielle ouverte ne publie de ventes localisables. Preuves live du 17 décembre 2026 : DGFiP data.gouv 200 mais 6 .txt.zip et DVF géolocalisées 200 excluent Alsace/Moselle/Mayotte ; geo-dvf départemental 2021–2025 404 NoSuchKey pour 57/67/68/976 (témoins 54/75 200) ; API Cerema DVF+ count 0 pour 57463/67482/68066/97611 contre 33433 pour Nancy 54395 ; compilation data.gouv non officielle 57/67/68 = 664 octets (en-tête, 0 vente), 976 absent ; EPELFI/PERVAL payants ; Strasbourg total_count 0 ; DataGrandEst/Mayotte/data.gouv/IGN/INSEE sans mutations. Ce détail est dans docs/france/DVF.md.
Code : src/layers/franceIgn/zoneFlux.js expose DVF_ABSENCE_SOURCES (6 sources nommées URL/réponse) et blockage() propage sourceUrl, explication et sourcesTestees. Les 14 cas DVF restent bloqués nommément : Mayotte 8, Metz 2, Strasbourg/Eurométropole 3, Bas-Rhin département 1. Les 6 autres blocages sont les permis étrangers (Australie 3, Canada 2, États-Unis 1) ; ATL-07614 porte aussi un blocage cadastre (21 occurrences pour 20 cas).
Relevé : brut 967 réels / 33 bloqués / 0 erreur ; relance des 15 blocages transitoires → 13 resultat, ATL-04918 bascule en permis Ontario, ATL-00715 repasse resultat après recalcul ; fusion finale 980 / 20 / 0. Tests : tests/atlas-etape31-dvf-boamp.test.mjs (3/3), tests ciblés 12/12, atlas-etape19-qualite 4/4, lint/lint:atlas/boundaries/build/MCP 46/46 et index --check à 0.
