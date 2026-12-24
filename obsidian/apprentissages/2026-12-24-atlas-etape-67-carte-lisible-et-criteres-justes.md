---
date: 2026-12-24
session: "ATLAS étape 67 — carte lisible et critères justes 7313222726db7432d79f4b14"
sujet: "ATLAS étape 67 — carte mobile lisible (overlay, étiquettes, tracé, cadrage) et critères issus de la demande"
type: piege
notes: "[[INDEX]]"
source: "commits 5f473df3..62c2d699 ; prod atlas-etape67-20261224-1 et -2 ; captures/e67-tour01-mna.png à e67-tour18-logistique.png ; tests/atlas-etape67-carte-lisible-et-criteres-justes.test.mjs"
statut: apprentissage
---

# ATLAS étape 67 — carte mobile lisible et critères issus de la demande

Mesuré en prod 390×844 sur une seule conversation (18 tours, 36 messages, panneau IA fermé avant chaque capture) : 18/18 réponses et 18/18 actions carte, nouveau dossier aux tours 4, 7, 10, 13, 16 ; temps 3,8–23,5 s.

## Carte (famille A)
- Overlay dessiné sur canvas : boîte titre/source/légende placée sous HUD et recherche, au-dessus de la navigation ; titre et source retournés à la ligne, toutes les entrées de légende visibles avec puce/trait. `body.atlas-dossier-overlay` masque `#cartography-legend`, `.legend`, `.carto-map-scale` et `#tooltip` ; `hoverAt` neutralise les infobulles de démonstration pendant une réponse métier.
- Étiquettes : priorité départ > arrêt > cible > retenue/ex æquo > référence, 12 décalages candidats, détection de chevauchement (`overlaps`), boîte légende interdite, max 24 étiquettes, masquage si aucun emplacement.
- Tracé de tournée : orange 2,8 px avec liseré sombre et flèches de sens au 58 % ; 4 arrêts par défaut = 5 segments avec le retour, 3 arrêts = 4 segments.
- Cadrage : `fitDossierZoom(bbox)` calcule le zoom depuis la bbox, la taille caméra et les réserves haut/bas mobiles (245/235 px) ; l'ancien `zoomPourBbox` (5–11) n'est plus utilisé par le front.

## Critères (famille B)
- M&A : `dateMax` et `minEtab` nuls par défaut ; plafond `dvfMax` évalué après DVF et écrit dans les manques ; une cible au-dessus du plafond sort ou porte l'écart ; Le Havre 2 276 €/m² n'est jamais « Écart : aucun ».
- Implantation : `maxConcurrentsMode` `lt`/`lte` ; « moins de 2 concurrents dans la commune » = `< 2` sur la commune ; DVF logement dit approximation du prix du local.
- Prospection : « métropole <mot> » résolue dynamiquement en EPCI (`resoudreMetropole`), filtre EPCI sur cache/résultats, total recalculé sur l'EPCI (8 pour 20–49 salariés dans Grenoble-Alpes-Métropole, pas 35 pour l'Isère).
- Tournée, santé, logistique : aucun seuil par défaut (population, DVF, risques, officines, surface, durée) ; métadonnées `criteres` explicites ; « juste la population » efface les autres critères ; zones sous-dotées dit non mesuré ; généralistes non mesurés hors classement.
- Critères non mesurés (`ok: null`) exclus du dénominateur : l'accès A10 au tour 17 compte 1/1 critère mesuré et n'est jamais « déjà couvert ».
- Égalités : `exaequo` marque les communes à égalité, aucun `bestCode` seul, légende « commune à égalité (ex æquo, aucun avantage établi) », comparaison nommée explicite avec ce qui tranche ; Sedan/Balan dit sur la population seule quand c'est le seul critère.

## Pièges corrigés après la première preuve prod (seconde publication)
1. La relance d'implantation affichait encore « ≤ 2 concurrents » dans « Dossier conservé » alors que le dossier était en mode strict : utiliser `libelleConcurrents(cr)` aussi dans la relance.
2. Au 18e tour, `/api/ai/chat` répondait 413 « Corps trop grand » (limite 96 Ko pour 24 messages d'historique avec dossiers et tableaux) et le front basculait en mode local sans action carte : limite portée à 512 Ko (worker et serveur local).
3. `meta.agent`/budgets et tests WFS ou i18n restent en échec dans la suite complète, hors périmètre des fichiers modifiés.

## Limites restantes dites
- Le titre de l'overlay recouvre la ligne de compteurs du HUD sur mobile (titre et source entiers, mais superposition résiduelle avec le HUD).
- Étiquettes longues tronquées au bord droit (tour 3, tour 4).
- Double point cosmétique « hab.. » dans l'en-tête de relance tournée.
- M&A garde une tranche d'effectif 50–199 par défaut (écrite comme défaut de scénario, modifiable) ; prospection garde un effectif 10–49 par défaut (écrit).
- Surface commerciale, accès autoroutier A10, médecins généralistes et zones sous-dotées restent non mesurés (dits).
