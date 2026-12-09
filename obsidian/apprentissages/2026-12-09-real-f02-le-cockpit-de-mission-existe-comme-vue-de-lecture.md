---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F02 — Le cockpit de mission existe comme vue de lecture"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F02]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L1-L11 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L107-L129 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/data/atlas/missions.json#L3-L16 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/data/atlas/missions.json#L44-L55 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/data/atlas/engagements.json#L1-L6 ; PDF global p. 3, 4, 5, 12"
statut: apprentissage
---

# REAL-F02 — Le cockpit de mission existe comme vue de lecture

Périmètre : observé.

atlasCockpitSnapshot lit des fichiers de couverture, de roster, de missions et d’engagements. La fiche de mission livrée porte le statut proposal et a-decider ; ses engagements et preuves sont vides. Le fichier de registre des engagements livré est vide. Ces fichiers ne démontrent pas une chaîne de réservation ni une mission vendue ; ils ne permettent pas de conclure sur d’éventuels enregistrements privés hors du dépôt.

Conséquence proposée : Réutiliser le cockpit pour une première tranche verticale : une demande, un plan versionné, une capacité vérifiée, une confirmation enregistrée et une preuve finale. Ajouter des transitions métier et des reprises avant de considérer l’affichage comme une exécution.
