---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "API Recherche d’Entreprises : annee_tranche_effectif_salarie précède tranche_effectif_salarie et fausse le filtre effectif"
type: piege
notes: "[[INDEX]], [[CONTEXTE]]"
source: "src/layers/franceIgn/zoneBusiness.js (effectifCodeOf) ; mesure live Bordeaux 2026-12-16 ; tests/atlas-etape11-zone-business.test.mjs"
statut: apprentissage
---

# API Recherche d’Entreprises : annee_tranche_effectif_salarie précède tranche_effectif_salarie et fausse le filtre effectif

`scalarOf(obj, [/tranche|effectif/i])` prenait la première clé de l’objet qui correspondait au motif. Or l’API renvoie `annee_tranche_effectif_salarie` avant `tranche_effectif_salarie` : le code d’effectif valait « 2024 » ou « 2025 » au lieu de « 03 » ou « NN », et le filtre effectif ne pouvait jamais correspondre. Correction : `effectifCodeOf` cherche d’abord la clé exacte `tranche_effectif_salarie` / `tranche_effectif`, puis une clé contenant tranche et effectif sans `annee|year|date`. Mesure live après correctif : codes `03` et `NN`, `effectif=NN` retourne 1 objet et compte 1 exclusion. Le mock étape 11 inclut désormais le champ année avant la tranche pour éviter la régression.
