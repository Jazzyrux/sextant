---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "ATLAS — étape 26 : territoire Wikidata, portails régionaux et permis étrangers chiffrés"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "node scripts/run-atlas-simulation-qualite.mjs --sample=1000 --seed=20261217 --scope=etranger --concurrence=5 (rapport .etape26-etranger3.json) ; France --sample=100 --scope=metropole ; node --test tests/atlas-etape26-etranger-permis.test.mjs et tests ciblés (38/38) ; npm run lint:atlas, check:boundaries, cases:verify, build verts."
statut: apprentissage
---

# ATLAS — étape 26 : territoire Wikidata, portails régionaux et permis étrangers chiffrés

Les blocages zone-flux:permis étrangers venaient d’un géocodage régional erroné (homonyme ou centre pays). Résolution générique par Wikidata (P625/P17/P8402/P856) après Nominatim/Photon, rejet des lieux-dits, portails régionaux P8402 avec cache isolé par région, synonymes de permis multilingues et rejet des registres d’autorités d’urbanisme (Planning Act approval authority) qui produisaient un faux comptage. Résultat de l’échantillon 182 cas (graine 20261217) : 177 réels (97,3 %), 5 bloqués (2,7 %), 0 erreur, 14 occurrences officielles + 95 OSM (93 hors Vaud). Vaud est débloqué par la bbox corrigée (Lausanne) via OSM, aucune source officielle de permis n’étant disponible ; restent bloqués NSW, Wimmera, Ontario, Colombie-Britannique et Texas, avec portails testés dans la raison. Contrôle France : 12/34 réels, 22 bloqués, 0 erreur, 0 substitution.
