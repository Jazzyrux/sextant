---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "ATLAS — étape 26 après rebase : contrôle France 34/34 avec l’étape 23"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "node scripts/run-atlas-simulation-qualite.mjs --sample=100 --seed=20261217 --scope=metropole --concurrence=5 (rapport .etape26-france-post.json) ; git log 5ef5743b→rebased sur 33fa665b."
statut: apprentissage
---

# ATLAS — étape 26 après rebase : contrôle France 34/34 avec l’étape 23

Après rebase sur origin/main avec l’étape 23 conservée (33fa665b), le contrôle France court (34 cas, graine 20261217, scope metropole) donne 34/34 réels (100 %), 0 bloqué, 0 erreur, 0 substitution. Sur la base étape 25 seule (cfe3fa03), le même contrôle donnait 12/34 réels et 22 bloqués : c’est l’étape 23 qui lève les blocages France, sans régression liée à l’étape 26.
