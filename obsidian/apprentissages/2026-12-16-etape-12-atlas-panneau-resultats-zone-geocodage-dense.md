---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Étape 12 ATLAS : panneau résultats par zone, filtres NAF/effectif, tournée, RH et géocodage dense par lots"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/zone-results.js ; src/layers/franceIgn/zoneBusiness.js ; tests/atlas-etape12-zone-results.test.mjs ; mesures live 2026-12-16"
statut: apprentissage
---

# Étape 12 ATLAS : panneau résultats par zone, filtres NAF/effectif, tournée, RH et géocodage dense par lots

Le panneau `zone-results.js` réutilise le panneau latéral existant sans nouveau framework : preuve de zone (bbox, source, date, pages, octets, latence), liste paginée des champs réels, filtres NAF (732 catégories) et effectif (16 tranches) lus par `/api/atlas/zone-referentials?name=naf|effectif`, recherche NAF, CSV échappé RFC 4180 avec nom daté, tournée par proximité haversine puis matrice réelle `/api/atlas/zone-travel` plafonnée à 6 points avec plafond chiffré sans troncature, et calibrage RH sans extrapolation. Le filtre effectif est appliqué côté client car l’API amont ignore `tranche_effectif_salarie`. Le géocodage dense déduplique les adresses, traite par lots de 8, garde le cache 24 h et porte `DEFAULT_MAX_GEOCODE` à 500 : la zone dense de 151 autorisations passe de blocage à 8 objets localisés (141 adresses uniques, 6 non géocodées, 137 hors bbox) en 71,5 s réels ; le plafond restant est explicite et chiffré. Vérifié par 8 tests étape 12 et 102/102 tests de régression ; écran non ouvert dans un navigateur.
