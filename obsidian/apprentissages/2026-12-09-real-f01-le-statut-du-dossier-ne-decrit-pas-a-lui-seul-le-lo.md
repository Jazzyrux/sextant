---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F01 — Le statut du dossier ne décrit pas à lui seul le logiciel actuel"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F01]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/standalone/application.js#L23-L45 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/standalone/application.js#L50-L105 ; PDF global p. 22, 35, 40"
statut: apprentissage
---

# REAL-F01 — Le statut du dossier ne décrit pas à lui seul le logiciel actuel

Périmètre : observé.

Le code audité compose déjà une application avec vues, scène, catalogue, recherche, contrôles, données et outils. Le statut de proposition qualifie les engagements du dossier et ses objets prévus. Cette lecture statique ne vérifie ni l’instance qui tourne chez Jules ni sa disponibilité publique.

Conséquence proposée : Commencer par une matrice exigence → composant existant → preuve → écart. Marquer chaque tâche réutilisable, à compléter, à vérifier ou réellement nouvelle avant de développer ; ne pas recréer les vues, la recherche ou le catalogue déjà présents.
