---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F07 — La migration de lignes ne garantit pas la parité de rapprochement"
type: fait_non_verifie
notes: "[[execution/conception/corrections/REAL-F07]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L10-L13 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L139-L181 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/store.js#L753-L796 ; PDF global p. 33"
statut: apprentissage
---

# REAL-F07 — La migration de lignes ne garantit pas la parité de rapprochement

Périmètre : inféré.

Le module PostgreSQL documente que le classement des sources par champ, les alias et le nom normalisé restent dans le store SQLite. Dans upsertMany, la liste de colonnes est l’union des colonnes du lot ; une colonne manquante dans une ligne reçoit null, puis toutes les colonnes du lot sont remplacées en cas de conflit. On en déduit un risque de perte de valeur pour des lots hétérogènes, à confirmer par un cas reproductible ; aucune perte réelle n’est constatée ici.

Conséquence proposée : Construire une recette de migration avec deux sources contradictoires, un champ absent, un null explicite, un homonyme et un alias. Vérifier conservation des valeurs et provenance, puis définir une politique identique ou une divergence assumée avant le basculement des imports.
