---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "Étape 43 : simulation ATLAS orchestrée hors Worker en unités bornées à 50 sous-requêtes"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "Brief atlas-etape43-simulation-orchestree-hors-worker.md ; preuve Node locale ATL-02352/ATL-08682 du 2026-12-17 ; tests/atlas-etape43-simulation-orchestree.test.mjs"
statut: apprentissage
---

# Étape 43 : simulation ATLAS orchestrée hors Worker en unités bornées à 50 sous-requêtes

Le Worker expose un mode unité sans état ni appel interne : GET simulation?unite=plan (couches, WFS, grille, filtre NAF résolu), GET unite=zone-flux (une tranche BAN via sliceStartIndex/slicePages ou entreprises via startPage/slicePages=8, agrégat compact + curseur + done), GET unite=wfs (tranche WFS brute agrégée) et POST unite=assemblage (reconstruit le résultat moteur depuis les cellules fusionnées, exports json/csv/texte/geojson/pdf). Le client public/atlas/simulation-orchestre.js enchaîne les unités (parallélisme 3, reprise 429/5xx/522, curseurs, fusion des agrégats, POST assemblage). Preuve locale Node avec comptage de toutes les sous-requêtes et plafond dur 50 : ATL-02352 Landes = 12 unités, 14 invocations, 39,1 s, max 16 sous-requêtes (9 externes, 11 assets), 116 114 adresses BAN, 145 923 routes WFS, 3 entreprises lues / 0 placée (NAF 08.11Z, établissements inactifs), score 25,8, aucun blocage ; ATL-08682 Oise = 27 unités, 29 invocations, 165,1 s, max 16 sous-requêtes (11 externes, 11 assets), 313 322 adresses BAN, 180 005 routes WFS, 668 entreprises lues / 128 placées (NAF 80.10Z), score 19,1, aucun blocage. Les caches par requête ne changent pas le maximum à froid : plan 16, unité entreprises froide 11 externes, WFS froide 9 externes, BAN froide 5 externes, assemblage 11 assets sans externe.
