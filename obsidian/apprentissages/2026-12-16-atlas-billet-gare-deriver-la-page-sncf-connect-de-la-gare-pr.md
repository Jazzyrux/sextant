---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — billet gare : dériver la page SNCF Connect de la gare précise depuis Wikidata"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js (stationTicket, sncfConnectStationUrl), tests atlas-place-sheet.test.mjs, recherche web SNCF Connect"
statut: apprentissage
---

# ATLAS — billet gare : dériver la page SNCF Connect de la gare précise depuis Wikidata

Pour une gare opérée par SNCF, le bouton billet doit ouvrir la page SNCF Connect de cette gare précise, jamais la homepage ou une page générique. Le slug est dérivé sans hardcode des labels, alias et sitelink Wikimedia, et la ville de P131 (en retirant « Ne arrondissement de ») : Gare de Lyon (Paris-Lyon, P131 12e arrondissement de Paris) → https://www.sncf-connect.com/gares/paris/paris-gare-de-lyon ; Lyon-Part-Dieu (P131 Lyon) → https://www.sncf-connect.com/gares/lyon/lyon-part-dieu ; Strasbourg-Ville → https://www.sncf-connect.com/gares/strasbourg. Les pages SNCF Connect renvoient 403 aux fetch serveur mais sont visibles au navigateur ; si l’opérateur n’est pas SNCF et qu’aucune page de gare spécifique n’existe, la fiche affiche un blocage chiffré au lieu d’un lien générique.
