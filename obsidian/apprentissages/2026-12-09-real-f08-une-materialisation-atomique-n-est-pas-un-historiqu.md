---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F08 — Une matérialisation atomique n’est pas un historique métier"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F08]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L51-L89 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L117-L134 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L192-L207 ; PDF global p. 7, 11 ; PDF global p. 33"
statut: apprentissage
---

# REAL-F08 — Une matérialisation atomique n’est pas un historique métier

Périmètre : observé.

L’ingestion atlasSql reconstruit les tables de points et de couches dans une transaction : elle efface le contenu courant puis le remplace, avec rollback en cas d’échec. Le schéma conserve fetched_at et ingested_at pour la couche, mais ce chemin ne conserve pas à lui seul les versions précédentes ni les intervalles de validité des faits. Des archives externes éventuelles n’ont pas été vérifiées.

Conséquence proposée : Conserver une entrée immuable autorisée et un manifeste de version avant matérialisation. Définir les dates métier et de connaissance, le traitement des corrections et la rétention. Tester un rejeu documentaire avec événement tardif ; ne pas en déduire une validation prédictive indépendante.
