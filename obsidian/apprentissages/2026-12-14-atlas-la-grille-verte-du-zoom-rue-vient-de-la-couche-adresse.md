---
date: 2026-12-14
session: "chat 684d07bfe1dffee2d7bff236 (globe iPhone / fond lisible)"
sujet: "ATLAS — la grille verte du zoom rue vient de la couche Adresses, pas des Parcelles cadastrales"
type: fait_verifie
notes: "[[volumes/vol-01/11-une-interface]]"
source: "commit 7cc6685d · capture screenshots/atlas-iphone/diag-d-sans-ban.png · node --test src/atlasDvfHeat.test.mjs"
statut: apprentissage
---

# ATLAS — la grille verte du zoom rue vient de la couche Adresses, pas des Parcelles cadastrales

Au zoom rue, les carrés verts dessinés sur l imagerie venaient de deux couches de live-layers.js : « Parcelles cadastrales » (fr-cadastre-parcels, 165 844 points) et « Adresses » (fr-ban-adresses, 26 056 276 objets). Mesure : en coupant fr-ban-adresses sur la page publiée, la grille disparaît (captures diag-c.png et diag-d-sans-ban.png). En coupant fr-cadastre-parcels, elle reste. Ne pas conclure depuis le panneau de sélection : il affichait « Parcelles cadastrales · 165 844 points » alors que le peintre visible était la couche des adresses.
