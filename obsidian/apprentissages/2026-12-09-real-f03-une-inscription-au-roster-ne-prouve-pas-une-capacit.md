---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F03 — Une inscription au roster ne prouve pas une capacité accomplie"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F03]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L113-L139 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L233-L249 ; PDF global p. 10, 11 ; PDF global p. 24, 25, 26"
statut: apprentissage
---

# REAL-F03 — Une inscription au roster ne prouve pas une capacité accomplie

Périmètre : observé.

Le cockpit compte les entrées du roster et les regroupe par fournisseur et modèle. Il précise lui-même qu’un agent inscrit n’est pas un agent ayant réussi un run. Ces métriques décrivent des déclarations ; elles ne prouvent ni disponibilité actuelle, ni mandat, ni succès d’exécution, ni capacité commerciale d’un opérateur externe.

Conséquence proposée : Relier une capacité affichée à un type de tâche, une portée, un mandat daté, un dernier résultat vérifié et un état de disponibilité. Garder les compteurs de roster séparés des runs réussis, des agents réellement actifs et des engagements externes.
