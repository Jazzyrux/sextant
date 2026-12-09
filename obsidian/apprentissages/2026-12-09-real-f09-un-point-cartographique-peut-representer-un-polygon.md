---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F09 — Un point cartographique peut représenter un polygone estimé"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F09]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L14-L20 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L44-L66 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L247-L255 ; PDF global p. 27, 28"
statut: apprentissage
---

# REAL-F09 — Un point cartographique peut représenter un polygone estimé

Périmètre : observé.

La couche atlas explique qu’un polygone peut être réduit à son centroïde et signalé comme estimé ; ses statistiques comptent les points positionEstimated. Le niveau géographique visible varie avec le zoom. Une décision de proximité ou de desserte ne peut donc pas traiter uniformément ces représentations comme des positions ponctuelles mesurées.

Conséquence proposée : Porter positionBasis, géométrie source et précision dans la LayerSpec et dans les résultats d’outils. Distinguer affichage de localisation et calcul métier ; refuser ou qualifier une distance lorsque les données ne justifient pas cette précision.
