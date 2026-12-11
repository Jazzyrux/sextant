---
date: 2026-12-11
session: "freebuff/d5b088bd90e3d891956b0d20"
sujet: "Consolidation des couches : un fichier par groupe, ids inchangés"
type: decision
notes: "[[CONTEXTE]], [[INDEX]]"
source: "npm test 14114 tests 14109 réussis 0 échec ; npm run build 1391 modules ; check:boundaries 0 ; probe 0 ; docs/worldmonitor-repartition.md §4"
statut: apprentissage
---

# Consolidation des couches : un fichier par groupe, ids inchangés

Lot 4 : marketCells, marketRoutes et marketReference sont désormais un seul fichier, src/layers/market/index.js — une seule vie (collection, lecture, erreur) et trois vues ; les ids market-cells, market-routes et market-reference ne changent pas, le catalogue reste à 159 entrées. Le groupe businesses/companiesWorld est bloqué : businesses.js est un doublon assumé de la liste noire, c’est une décision de Jules. Les autres groupes (ckan ×4, firms/perimeters, flights/military/localAdsb, places, news/worldFeeds, transit/rail) ne sont pas tentés : leurs lecteurs sont distincts, une fusion serait une refonte et pas un dédoublonnage, un lot par groupe.
