---
date: 2026-12-17
session: "freebuff/5220083374105c0ee33de59c"
sujet: "Étape 30 : WFS routes sans plafond, DVF et permis étrangers nommés"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "docs/ATLAS-SIMULATIONS.md (étape 30)"
statut: apprentissage
---

# Étape 30 : WFS routes sans plafond, DVF et permis étrangers nommés

Le plafond de 50 000 objets sur les routes WFS venait du flux borné ; la route /api/atlas/wfs-zone bascule roads sur queryZoneRaw (raw-relay multi-pages sans plafond d’objets/pages/octets). Oise 180 005, Alpes-Maritimes 175 602 et Landes 145 923 passent résultat (charge_voirie métropole 7/7) ; la simulation vérifie features.length === matched.
DVF : la DGFiP ne publie ni l’Alsace (67/68), ni la Moselle (57), ni Mayotte (976) ; HEAD 2021–2025 sur files.data.gouv.fr/geo-dvf = 404 NoSuchKey. Les blocages nomment désormais source, URL, millésimes et réponse 404.
Permis étrangers : aucune source officielle ouverte ne donne de comptage exact dans la bbox des 6 cas (Wimmera, NSW, Ontario, Colombie-Britannique, Texas, Vaud) ; les raison et preuve listent les portails testés ; Vaud coûte 1 CHF/km² + 25 CHF, WFS 400/REST 403, substitut OSM variable.
Relevé 1 000 : brut 970/30 après 2 h 30 (9 blocages transitoires : 4 permis France, 4 population, 1 Espagne/Overpass), fusion avec relances = 979/21/0 ; 1 BOAMP Haute-Marne bloqué car aucun objet de la couche dans la bbox ; contrôle France court 34/34.
Piège : le chemin de repli DiDo /rows de queryPermis peut boucler jusqu’à 1 000 pages par département (≈3 s/page) quand le CSV échoue ; ne pas lancer un relevé 1 000 sans surveillance ni relance ciblée des blocages transitoires.
