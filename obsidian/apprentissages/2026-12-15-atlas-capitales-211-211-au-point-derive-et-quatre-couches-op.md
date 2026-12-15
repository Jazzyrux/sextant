---
date: 2026-12-15
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — capitales 211/211 au point dérivé et quatre couches Open-Meteo"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]], [[apprentissages/2026-12-15-couches-mcp-atlas-lecture-entiere-par-fenetres-et-rattacheme]]"
source: "commits 3189bf0a246228bd1e2a871379f8227b7dd05cee, 70565917b4f1318ac3bf40b24ed7100d1746f381, 166142765248facbd88e908e58f22bc4a6a68cbf ; lint:atlas / check:boundaries / build OK ; nbval 100/100 par source"
statut: apprentissage
---

# ATLAS — capitales 211/211 au point dérivé et quatre couches Open-Meteo

Règle ATLAS appliquée : une donnée localisable est toujours posée. Willemstad (CW), Marigot (MF) et Philipsburg (SX) n'ont pas de coordonnée publiée par l'API pays Banque mondiale (latitude/longitude vides, Number("")=0 les plaçait à (0,0) et elles étaient exclues) ; elles sont maintenant posées au centre administratif Wikidata P625 (Q132679, Q200605, Q30958) avec pointDerived/pointSource dans la fiche : météo 211/211, qualité de l'air 211/211. Marine : 107 capitales littorales posées sur 211, 104 hors mer du modèle inscrites dans la fiche. Quatre couches Open-Meteo ajoutées : altitude 2 280 communes ≥ 5 000 hab. (23 lots de 100, 5 fenêtres, 379 277 o ; l'API Elevation ne renvoie pas de coordonnée de grille, modelLat/modelLon retirés et fiche corrigée), flood 135 communes ≥ 50 000 (4 valeurs en cellule GloFAS voisine 0,05° : Antibes, Cannes, La Seyne-sur-Mer, Nouméa ; 52 831 o), normales 1991-2020 101 chefs-lieux (référentiel statique 39 218 o, modèle MRI_AGCM3_2_S, température moyenne seule, précipitations non incluses : 2 variables x 101 points = 15 810 appels pondérés > plafond quotidien 10 000 ; lecture 10 958 jours/point), ensemble 7 j 101 chefs-lieux (ECMWF IFS 0.025°, 51 membres, 41 106 o). Piège quota : climat+archive bloqués sur l'IP VM jusqu'à 00:00 UTC ; les 22 points climat manquants et 8 contrôles frais lus via GitHub Actions. Vérifications nbval 100/100 par source ; lint:atlas, check:boundaries, build à 0 ; commits 3189bf0a, 70565917, 16614276.
