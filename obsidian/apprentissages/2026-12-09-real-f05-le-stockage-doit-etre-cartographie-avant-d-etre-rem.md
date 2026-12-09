---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F05 — Le stockage doit être cartographié avant d’être remplacé"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F05]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/store.js#L16-L24 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/store.js#L470-L492 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L18-L32 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L495-L499 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/postgres.mjs#L16-L57 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L1-L19 ; PDF global p. 33, 35, 36"
statut: apprentissage
---

# REAL-F05 — Le stockage doit être cartographié avant d’être remplacé

Périmètre : observé.

Le dépôt contient un store SQLite d’entreprises, un chemin d’écriture PostgreSQL sélectionné par configuration, un adaptateur PostgreSQL pour le hub et une matérialisation SQLite des couches CKAN. Leur existence est observée ; la configuration réellement active, la cohérence entre chemins et les performances en charge ne sont pas vérifiées ici.

Conséquence proposée : Produire la carte des écrivains, lecteurs, bases de référence, caches et exports. Choisir la cible par flux et vérifier la parité avant migration. Introduire un éventuel stockage objet ou format analytique sur un besoin de versionnement et de volume mesuré, avec une décision distincte.
