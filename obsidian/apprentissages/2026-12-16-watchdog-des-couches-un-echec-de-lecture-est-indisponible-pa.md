---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Watchdog des couches : un échec de lecture est indisponible, pas chargé ni vide"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-engine.js (summarize) ; public/atlas/place-card.js (renderLayers) ; test atlas-place-engine.test.mjs ; recette 20 points graine 20261217"
statut: apprentissage
---

# Watchdog des couches : un échec de lecture est indisponible, pas chargé ni vide

La ventilation des couches comptait une couche déclarée en erreur de lecture comme chargée et vide (ex. La Ferrière, 1 couche indisponible comptée dans loaded). Correction : summarize marque le statut unavailable, counts.loaded exclut les indisponibles et counts.declared garde le total ; l’index déclaré compte les décisions lue/indisponible/hors-emprise séparément. La fiche affiche désormais « X jointe(s) / Y lue(s) sur Z déclarée(s) » et liste les couches indisponibles à part. Vérifié sur les 20 points : 34 déclarations à chaque point, totaux cohérents (ex. Grigny 28 lues + 6 hors-emprise ; La Ferrière 27 lues + 1 indisponible + 6 hors-emprise).
