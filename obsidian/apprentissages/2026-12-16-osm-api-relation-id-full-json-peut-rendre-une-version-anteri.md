---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "OSM API : /relation/{id}/full.json peut rendre une version antérieure de la relation"
type: piege
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/atlas-step6-lines.mjs ; canaux Q120867653 et Q134298724 relus en relation/16152284 v3 et relation/17408745 v4"
statut: apprentissage
---

# OSM API : /relation/{id}/full.json peut rendre une version antérieure de la relation

Constaté sur les relations 16152284 et 17408745 : /full.json renvoyait les versions 2 et 3 alors que /relation/{id}.json renvoyait les versions courantes 3 et 4 (tags wikidata différents). Pour une géométrie complète et à jour, lire /relation/{id}.json puis chaque way membre par /way/{ref}/full.json ; pour une relation supprimée (HTTP 410), lire /history.json, prendre la dernière version visible, puis relire les ways membres et, si un way est supprimé, la dernière version visible de ses nœuds dans /node/{id}/history.json. Ne pas confondre un way P402 supprimé avec la relation active qui porte le même identifiant numérique : vérifier le tag wikidata.
