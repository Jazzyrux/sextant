---
date: 2026-12-16
session: "freebuff/7313222726db7432d79f4b14"
sujet: "ATLAS front — passe qualité HIG, mobile tactile et mesure après republication"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "index.html ; public/atlas/*.css, starnet.js, infocards.js, place-sheet.js ; mesure navigateur 1440x900 req-atlas-quality-20261216-2 (2026-12-16)"
statut: apprentissage
---

# ATLAS front — passe qualité HIG, mobile tactile et mesure après republication

Passe qualité du front ATLAS en place, sans nouveau fichier : tokens et focus visibles dans index.html, hairlines 0,5 px en 2dppx, cibles tactiles 44 px, échelle typo mobile, états de chargement/erreur StarNet dans le HUD (#starnetStatus, data-starnet-state), onglets clavier dans les fiches, refonte de infocards.css et alignement de studio.css et coordination.css qui chargent après le style inline. Placement responsive : plus aucun chevauchement desktop ni mobile ; fiche mobile au-dessus de la barre de navigation, contrôles secondaires masqués quand une fiche est ouverte, tiroir et barre de contexte décalés. Mesure avant/après (contexte neuf, cache off, 1 passe à 1440x900) : 3991 → 3982 Ko transférés, 250 → 251 requêtes, 12116 → 11993 Ko décodés, tas 84,9 → 82,8 Mio, FCP 652 → 804 ms, DCL 3063 → 3504 ms, load 4485 → 4222 ms, 125 points ; CSS 12 fichiers 34 Ko (contre 32,7 Ko), JS 141 fichiers 3208 Ko. Contrôles en ligne : 4 routes StarNet en 200 (carte 125/125 localisés, 6 bureaux vides, intel 2 blockers, plateforme 25 calques/3 agents/103 connecteurs/8 skills/5 cas d’usage) ; clic Lyon ouvre la fiche desktop, tap tactile Lyon ouvre la fiche mobile (8,210,382,652), 0 chevauchement, 0 cible sous 44 px, recherche à 16 px ; 71 tests ciblés passent. Main distante avancée pendant la passe (5 commits taxis) : rebasés et republiés ensemble dans req-atlas-quality-20261216-2 (published true, 2026-12-16T09:36:06Z). Reste connu hors périmètre : 2 tests atlas-* échouent déjà avant la passe (fixture atlas-receipts sans atlas-zones.mjs ; forme du calque dans atlas-live-selection).
