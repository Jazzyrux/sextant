---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F10 — Le dernier essai de chargement n’est pas la fraîcheur du fait"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F10]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L149-L163 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L259-L271 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L57-L67 ; PDF global p. 27, 33, 36"
statut: apprentissage
---

# REAL-F10 — Le dernier essai de chargement n’est pas la fraîcheur du fait

Périmètre : observé.

Dans createAtlasLayer, lastUpdate reçoit Date.now() dans finally, y compris après une erreur de chargement. Cette valeur décrit donc la fin de la dernière tentative locale. Le stockage de couche possède par ailleurs fetched_at et ingested_at. Ces horodatages doivent rester distincts de la période du phénomène observé et de la date de publication de la source.

Conséquence proposée : Nommer et propager last_attempt_at, last_success_at, published_at, observed_period et ingested_at selon ce qui existe. Définir l’affichage après échec, le seuil de péremption et l’abstention sur une donnée trop ancienne ; ne pas remplacer une date inconnue par l’heure du navigateur.
