---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "refDir.csv Cerema : en-tête 20 colonnes pour 19 champs par ligne (décalage à détecter)"
type: piege
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js (parseRoadReference) ; transport.data.gouv.fr/resources/79167/download"
statut: apprentissage
---

# refDir.csv Cerema : en-tête 20 colonnes pour 19 champs par ligne (décalage à détecter)

Le référentiel des stations de comptage Cerema (refDir.csv) a un en-tête à 20 colonnes (dont code_insee_commune) alors que chaque ligne en compte 19 : lire x_deb/y_deb par index d'en-tête donne un champ vide ou y_deb, et 0 capteur localisé. Le parseur teste les décalages possibles et retient celui qui convertit le plus de couples Lambert-93 en coordonnées métropolitaines valides (41-52 N, -6 à 10 E), tout en gardant code_pme en tête et source inchangé ; résultat : 736 capteurs localisés sur 1207 lignes, axe et code_traficolor corrects (ex. MB631.B8 → A620, 43.6440 N, 1.4217 E).
