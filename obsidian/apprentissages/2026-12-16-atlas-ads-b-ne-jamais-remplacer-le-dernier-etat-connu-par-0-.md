---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — ADS-B : ne jamais remplacer le dernier état connu par 0 aéronef"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "commit e28bbc84, tests atlas-worker-flux.test.mjs et atlas-place-sheet.test.mjs (48/48), mesure LFLL 3 chargements"
statut: apprentissage
---

# ATLAS — ADS-B : ne jamais remplacer le dernier état connu par 0 aéronef

Quand toutes les sources ADS-B échouent, le Worker renvoie la dernière réponse valide en HTTP 200 avec stale:true, fetchedAt d'origine et ageSeconds ; la fiche calcule l'âge depuis fetchedAt et l'affiche (« positions il y a 24 s »). Si même le Worker est injoignable, la fiche relit le dernier état stocké dans localStorage et le dessine encore avec son âge. Un 429/403 met la source en quarantaine 180 s sans la rappeler ; la fiche fait jusqu'à deux nouveaux essais après 300 ms puis 700 ms. Le test de cache doit vérifier qu'une seconde requête de la même zone ne rappelle pas l'amont, et le test de quarantaine qu'une source 429/403 n'est plus appelée pendant la fenêtre.
