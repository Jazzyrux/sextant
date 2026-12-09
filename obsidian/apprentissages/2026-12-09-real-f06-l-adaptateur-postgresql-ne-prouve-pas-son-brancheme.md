---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F06 — L’adaptateur PostgreSQL ne prouve pas son branchement dans la route du hub"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F06]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/docs/DB-MIGRATION.md#L157-L187 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/server.mjs#L120-L129 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/server.mjs#L699-L709 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/postgres.mjs#L96-L106"
statut: apprentissage
---

# REAL-F06 — L’adaptateur PostgreSQL ne prouve pas son branchement dans la route du hub

Périmètre : observé.

La documentation relate un résultat PostgreSQL pour cette route. Au commit audité, services/hub/server.mjs fait passer /query par runSql, qui refuse explicitement une connexion dont kind diffère de sqlite. Un adaptateur PostgreSQL séparé existe. Ce désaccord entre récit documentaire et chemin de code appelle une reproduction sur la version réellement déployée ; il ne prouve pas que le compte rendu historique était faux.

Conséquence proposée : Écrire un contrôle d’intégration de la route avec une connexion PostgreSQL isolée et rapprocher commit du serveur, configuration et résultat. Selon la preuve, brancher l’adaptateur ou corriger la documentation. Garder le connecteur non qualifié pour cette route tant que la recette ne passe pas.
