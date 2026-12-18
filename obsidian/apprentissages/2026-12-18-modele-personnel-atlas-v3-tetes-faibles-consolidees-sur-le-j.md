---
date: 2026-12-18
session: "chat 5220083374105c0ee33de59c — consolidation têtes faibles modèle personnel"
sujet: "Modèle personnel ATLAS v3 : têtes faibles consolidées sur le jeu enrichi"
type: fait_verifie
notes: "[[docs/ATLAS-MODELE-PERSONNEL]], [[INDEX]]"
source: "node scripts/train-atlas-policy.mjs (graine 20261218, 208,5 s) ; public/data/atlas-policy/training-report.json ; comparaison modèle v2 3bab6cbb sur la même validation ; docs/ATLAS-MODELE-PERSONNEL.md"
statut: apprentissage
---

# Modèle personnel ATLAS v3 : têtes faibles consolidées sur le jeu enrichi

Le jeu d’entraînement est enrichi sans toucher au corpus ni coder de table : 49 494 exemples (44 402 train / 5 092 validation) dont 14 796 variantes d’invention en train seulement (validation invention inchangée à 474 cas réels), 8 formulations par skill (1 912), 5 formulations × 2 communes par couche de lecture (2 060), 5 formulations de recherche de couches (1 190), affichage-zone 5 656, action-carte 2 444, liste-couches 60, référentiels 32. Le runtime de copie lexicale générique accepte la partie après préfixe repo:/atlas: et la copie par mots significatifs (pluriel simple/préfixe), sans table en dur. Réentraînement réel CPU (graine 20261218, 384 traits, 30 époques, lr 0,8, 208,5 s, poids 6 339 676 octets). Validation séparée 5 092 : outil 9,72 → 100 %, couche 0,12 → 100 %, gabarit 0,20 → 100 %, paramètres 0,20 → 99,98 %, combiné 0 → 99,98 % ; 28 replis. Sur la même validation, le modèle v2 précédent faisait 97,94 / 99,65 / 95,37 / 95,37 % et 329 replis. Familles faibles : skill 97,79 → 100 % (n 272), lecture-couche 65,31 → 100 % (n 271), recherche-couches 78,75 → 100 % (n 160), liste-couches 20 → 100 % (n 10), référentiels 20 → 100 % (n 5), affichage-zone 95,07 → 100 % (n 893), action-carte 87,43 → 100 % (n 350), simulation-invention 99,58 → 99,79 % (n 474, 1 erreur restante stress_foncier au lieu de reseau_partenaires). La paraphrase libre « Affiche les routes du département des Landes » est désormais résolue avec confiance 0,9414 sans repli.
