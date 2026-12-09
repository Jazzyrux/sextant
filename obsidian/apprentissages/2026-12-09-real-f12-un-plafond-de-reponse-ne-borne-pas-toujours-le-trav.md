---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F12 — Un plafond de réponse ne borne pas toujours le travail de requête"
type: fait_non_verifie
notes: "[[execution/conception/corrections/REAL-F12]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/server.mjs#L120-L129 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/postgres.mjs#L96-L106 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/postgres.mjs#L114-L140 ; PDF global p. 35, 37"
statut: apprentissage
---

# REAL-F12 — Un plafond de réponse ne borne pas toujours le travail de requête

Périmètre : inféré.

Le chemin SQLite du hub appelle statement.all avant de tronquer le tableau ; l’adaptateur postgresRows attend pool.query puis applique slice. Sans limite adaptée dans la requête, ces fonctions peuvent recevoir plus de lignes que leur réponse n’en expose. Il s’agit d’un risque déduit de l’ordre des opérations, pas d’une mesure d’épuisement mémoire. Le module possède aussi un parcours PostgreSQL paginé par clé, qui offre une base de réemploi pour les exports.

Conséquence proposée : Ajouter une recette de gros résultat, un budget de durée et de lignes examinées, puis privilégier requêtes bornées, curseurs ou exports asynchrones selon l’usage. Mesurer mémoire, latence et coût avant de promettre l’accès simultané à des milliers de sources.
