---
date: 2026-12-18
session: "chat 5220083374105c0ee33de59c — réentraînement modèle personnel corpus v2"
sujet: "Modèle personnel ATLAS réentraîné sur le corpus métier v2 (3 200 cas français)"
type: fait_verifie
notes: "[[docs/ATLAS-MODELE-PERSONNEL]], [[INDEX]]"
source: "node scripts/train-atlas-policy.mjs (graine 20261218, 75,5 s) ; public/data/atlas-policy/training-report.json ; tests ciblés 4/4, MCP 48/48 ; docs/ATLAS-MODELE-PERSONNEL.md"
statut: apprentissage
---

# Modèle personnel ATLAS réentraîné sur le corpus métier v2 (3 200 cas français)

Le corpus d’invention v2 (3 200 cas français uniques, 80 secteurs, 400 contraintes métier réelles, 42 types de calcul, 14 décisions, une passe JSONL) remplace l’ancien corpus multilingue. Le générateur de jeu de données lit l’index v2 et les passes JSONL, filtre langue=fr, conserve acteur/contraintes/décision/zone et cible pour chaque cas atlas_simulation avec {type: type_calcul, zone: zone}, sans table codée en dur. Jeu v2 : 24 669 exemples (21 053 train / 3 616 validation), 3 200 exemples simulation-invention, 19 gabarits, 1 676 classes cible et 439 cible2. Réentraînement réel CPU (seed 20261218, 384 traits, 30 époques, lr 0,8, 75,5 s, poids 6 329 304 octets) : validation avant → après outil 13,69 → 99,94 %, couche 0,22 → 99,56 %, gabarit 0,03 → 99,97 %, paramètres 0,03 → 99,00 %, combiné 0,00 → 99,00 % ; 153 replis. Faiblesses honnêtes : simulation-invention 98,31 % (6 erreurs de type, 2 de zone), skill 65,15 %, lecture-couche 91,30 %, recherche-couches 99,02 %, liste-couches et référentiels 0/1 exemple chacun. Normalisation générique des underscores en espaces pour la copie lexicale des étiquettes. Branchement MCP et chat inchangé et vérifié.
