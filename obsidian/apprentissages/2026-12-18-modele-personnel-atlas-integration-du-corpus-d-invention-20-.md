---
date: 2026-12-18
session: "freebuff/5220083374105c0ee33de59c"
sujet: "Modèle personnel ATLAS : intégration du corpus d’invention (20 000 cas, 11 langues) et cible zone"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "docs/ATLAS-MODELE-PERSONNEL.md ; public/data/atlas-policy/training-report.json ; .gev/training/atlas-policy/manifest.json ; node scripts/train-atlas-policy.mjs ; commit 1f157474"
statut: apprentissage
---

# Modèle personnel ATLAS : intégration du corpus d’invention (20 000 cas, 11 langues) et cible zone

Le commit 3568ed00 du chat 96ab2fe4 est arrivé sur origin/main pendant l’étape 46 (data/atlas/invention/cases-pass-01..04.jsonl, 20 000 cas, 11 langues). Le générateur découvre désormais data/atlas/invention via index.json et lit les JSONL. Jeu final : 41 052 exemples (34 965 train / 6 087 validation, graine 20261218), 728 doublons ignorés (dont 417 demandes d’invention identiques en texte et zone avec type_calcul différent), 7 conflits, 30 déplacés ; 19 583 exemples simulation-invention ; 20 gabarits, 1 881 classes cible, 439 classes cible2. Essai mesuré : cibler type_calcul + zone depuis le texte seul donne 11,71 % sur simulation-invention (paramètres globaux 56,74 %) car le générateur tire la méthode indépendamment de l’archétype rédigé ; cible retenue = atlas_simulation + zone (99,90 % sur simulation-invention). Entraînement final : 231,1 s sur 4 vCPU, poids 6 910 187 octets (entraineLe 2026-12-18T01:53:52.694Z). Validation séparée : avant outil 8,13 / couche 0,22 / gabarit 0,02 / paramètres 0,02 / combiné 0 ; après outil 99,95 / couche 99,34 / gabarit 99,97 / paramètres 99,47 / combiné 99,47 ; 118 replis. Familles faibles : skill 65,15 %, lecture-couche 91,30 %, action-carte 98,51 %, affichage-zone 99,56 %, liste-couches 1 exemple 0 %. MCP 48/48, ciblés 19/19, lint/lint:atlas/boundaries/build verts ; suite complète relancée sur ce jeu final. Cette entrée remplace les chiffres de l’entrée précédente (21 469 exemples, 99,27 %).
