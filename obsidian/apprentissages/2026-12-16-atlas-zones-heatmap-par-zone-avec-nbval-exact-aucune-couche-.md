---
date: 2026-12-16
session: "chat freebuff/1064b3c7c5aa1482b85c07e9"
sujet: "ATLAS — zones : heatmap par zone avec nbval exact, aucune couche lourde au démarrage"
type: fait_verifie
notes: "[[volumes/vol-01/00-index]]"
source: "commits 1ee76855 (inventaire/index), dc6101e4 (API + nbval), 8050dc51 (front) ; node scripts/atlas-zones-nbval.mjs --draws=100 : 19/19 à 100/100 ; mesure CDP avant/après sur la carte."
statut: apprentissage
---

# ATLAS — zones : heatmap par zone avec nbval exact, aucune couche lourde au démarrage

Le boot de la carte ATLAS ne charge plus aucune couche lourde ni les 70 shards live-sources (catalogue live chargé à la première ouverture du tiroir Couches). Les 20 couches lourdes sont classées par seuils mesurés (P90 des octets/objets servis, aucun nom écrit à la main). 19 couches ont un index de zones shardé par tuiles de 5° ; la route /api/atlas/zones agrège les cellules de base (somme exacte des poids) par zone et sert la heatmap au zoom large, puis les points ou formes réels quand les éléments de la vue passent sous le seuil de détail mesuré (131072 octets / taille réelle d’un enregistrement). Le dézoom revient à la heatmap sans accumulation. Vérification : node scripts/atlas-zones-nbval.mjs --draws=100 compare 100 tirages par couche au recomptage direct des sources (avec la même chaîne cellule de base → zone) : 19/19 couches à 100/100. Mesure navigateur avant/après (cache vidé) : 271 → 202 requêtes, 4,72 → 2,85 Mo encodés, 24,20 → 7,80 Mo décodés, /data 75 → 7 requêtes ; aucune requête fr-dvf-sales ni live-sources au boot. Limite explicite de la route : MAX_ZONES=4096, réponse 413 au-delà.
