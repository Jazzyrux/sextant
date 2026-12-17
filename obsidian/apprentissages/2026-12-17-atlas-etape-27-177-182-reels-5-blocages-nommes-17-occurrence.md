---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "ATLAS étape 27 : 177/182 réels, 5 blocages nommés, 17 occurrences officielles et 92 OSM"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "Commandes : node scripts/run-atlas-simulation-qualite.mjs --sample=1000 --seed=20261217 --scope=etranger --out=.etape27-apres.json ; --sample=100 --seed=20261217 --scope=metropole --out=.etape27-france.json ; node --test tests/atlas-etape20..27 (45/45)."
statut: apprentissage
---

# ATLAS étape 27 : 177/182 réels, 5 blocages nommés, 17 occurrences officielles et 92 OSM

Échantillon étranger 182 cas (--sample=1000 --seed=20261217 --scope=etranger) après étape 27 : 177 réels (97,3 %), 5 bloqués (2,7 %), 0 erreur ; substitutions 17 officielles + 92 OSM (contre 14 + 95 à l'étape 26 : −3 OSM, +3 officielles), 73 cas avec substitution (cadastre 42, dvf 54, permis 13). 12 jeux officiels fournissent 17 comptages : 9 jeux déjà présents + Open Data Soft Liegenschaften: Parzellen (data.bs.ch, CC BY 4.0, Grundbuch- und Vermessungsamt, 15 226) + opendata.swiss Autorisation de construire - Objet (Genève, terms_open, 27 341) + opendata.swiss Parcelles ou biens-fonds de la mensuration officielle (Genève, terms_open, 6 630). Restent bloqués avec objetsLus=0 : zone-flux:permis pour Nouvelle-Galles du Sud, Wimmera, Ontario, Colombie-Britannique, Texas (5 cas + zone-flux:cadastre pour Wimmera). Contrôle France (--sample=100 --seed=20261217 --scope=metropole) : 34/34 réels, 0 bloqué, 0 erreur, 0 substitution ; un premier passage avait 2 blocages transitoires zone-flux:population (geo.api) avant un second passage propre. Tests ciblés 45/45, lint/lint:atlas/boundaries/cases:verify/build verts, MCP 46/46.
