---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Étape 13 ATLAS : rendu des couches B2B, cercles proportionnels et refus des retombées centre de commune"
type: methode
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/live-layers.js ; src/layers/franceIgn/zoneBusiness.js ; mesures live 2026-12-16"
statut: apprentissage
---

# Étape 13 ATLAS : rendu des couches B2B, cercles proportionnels et refus des retombées centre de commune

Pour que les couches par zone soient visibles et non seulement listées, `live-layers.js` utilise la couleur de `ATLAS_ZONE_FLUX.color(id)` pour les points : entreprises en ronds orange, permis en carrés roses, population en cercles dont le rayon suit `16 × sqrt(population / population_max)` borné à 3–16 px (aire proportionnelle à la population, rayon 4 px pour 500 hab. contre 16 px pour 8 000 hab.). Le rendu `mixed` dessine et indexe aussi ses points ; légendes et pastilles de liste lisent la couleur de couche, et `cartography-controls.js` masque la plage quand `scale === false`. Côté permis, l’index BAN par bbox (WFS limité à la zone, 47 adresses / 32 620 o / 491 ms dans la zone dense) et le plafond sur les adresses uniques restantes sont exposés avec `localization` (136/151 localisés, 90,07 %). Le géocodeur Géoplateforme renvoie souvent `type=municipality` (centre de commune) pour un lieu-dit rural absent de la BAN : refuser ces retombées (`coarseGeocode`, 9 comptées) vaut mieux que poser un point faux ; les 6 échecs et les 9 retombées restent comptés dans les blocages.
