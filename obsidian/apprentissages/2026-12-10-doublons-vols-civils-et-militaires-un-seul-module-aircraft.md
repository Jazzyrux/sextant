---
date: 2026-12-10
session: "freebuff/d0e7ac6c0c7a8653ef4bf853"
sujet: "Doublons vols civils et militaires: un seul module aircraft"
type: decision
notes: "[[INDEX]], [[apprentissages/00-index]]"
source: "PR #45 (commit f7aa6818) pour le groupe 1; groupe 2 verifie localement: 14040 tests, 0 echec, build et frontieres verts"
statut: apprentissage
---

# Doublons vols civils et militaires: un seul module aircraft

Une seule version de la logique des deux familles vit dans src/layers/aircraft/. flights/* et military/* ne gardent que des adaptateurs minces; les vraies differences passent en parametres (tag, getQuery, describeStale, distances de modele, hooks) et non en copies. Regle liee: src/testSupport/readLayerSource.mjs doit lire aussi src/layers/aircraft/*.js, sinon les assertions structurelles cherchent un corps qui a demenage et echouent a tort.
