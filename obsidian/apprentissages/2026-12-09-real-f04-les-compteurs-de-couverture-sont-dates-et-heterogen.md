---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F04 — Les compteurs de couverture sont datés et hétérogènes"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F04]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L41-L58 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L140-L153 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L184-L209 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L213-L231 ; PDF global p. 27, 30, 33"
statut: apprentissage
---

# REAL-F04 — Les compteurs de couverture sont datés et hétérogènes

Périmètre : observé.

Le modèle de lecture choisit le compteur du carnet entre mesure optionnelle, cache et rapport déclaré. Il présente séparément lignes recensées, promues, localisées et statuts de source. Le code qualifie la couverture de rapport daté. Ni un total de lignes ni une ligne de catalogue ne constituent un taux de couverture sans population de référence et définition de l’unité.

Conséquence proposée : Définir pour chaque mesure l’entité comptée, la date, le périmètre, la méthode de déduplication et le dénominateur disponible. Faire apparaître inconnu ou non mesuré lorsque la couverture ne peut pas être calculée ; conserver les rapports historiques comme tels.
