---
date: 2026-12-15
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Couches MCP ATLAS — lecture entière par fenêtres et rattachement des zones NWS"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "commits e84a1c736b1ca57c0c6efd0d358dda89e13d70e1, 846bd9055f0f484a884d5ba0e95d84d25daa5874, 39e71058c17f3661d760255d61a45eb5e705916d, 97604b4cf3cb7a31cf5b4dca9aa0ad544e1cb666, 1ab5e7f9a7b15b4f87fd42dddb41baa85897ea4e ; npm run lint:atlas / check:boundaries / build OK ; tests VM nbval 100/100"
statut: apprentissage
---

# Couches MCP ATLAS — lecture entière par fenêtres et rattachement des zones NWS

Open-Meteo : les 2 280 communes de 5 000 habitants ou plus sont lues en 8 lots sur 4 fenêtres de 60 s (590 points par fenêtre, lots 500+90, attente Retry-After sur 429), sans troncature ; l archive 2024 couvre 376 villes de 25 000 hab. ou plus et la mer 104 capitales littorales sur 208 géolocalisées. NWS : les 697 alertes actives ont toutes un polygone, 41 directs + 656 zonales rattachées à 1 029 zones uniques lues en série (forecast 1 024, fire 4, county 1), 0 zone sans géométrie publiée. Piège vérifié : l API pays de la Banque mondiale renvoie latitude/longitude vides pour Willemstad, Marigot et Philipsburg ; Number("")=0 les plaçait à (0,0), elles sont exclues (208 capitales géolocalisées sur 211). Autre piège : le lot IRVE parallèle a remis layers-search à ?v=20261215c alors que les assets sont servis immutable ; la tête reprend ?v=20261215h. Vérifications : nbval 100/100 sur les 23 couches, lint:atlas / check:boundaries / build à 0, commits e84a1c73, 846bd905, 39e71058, 97604b4c, 1ab5e7f9 puis bbe60c65 (IRVE).
