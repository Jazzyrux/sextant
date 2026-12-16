---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — fiche stade : clubs P466/P115, ESPN sans clé et entraînement récent"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "commit bcbaf856 ; scripts/place-nbval.mjs ; public/atlas/place-nbval-state.json"
statut: apprentissage
---

# ATLAS — fiche stade : clubs P466/P115, ESPN sans clé et entraînement récent

Fiche stade livrée (commit bcbaf856) : clubs résidents lus par P466/P115 directs + P115 inverse SPARQL Wikidata, filtrés (anciens, compétitions, équipes militaires exclus). Données sportives via ESPN sans clé : recherche /apis/search/v2, calendrier /apis/site/v2/sports/{sport}/{league}/teams/{id}/schedule, classement /apis/v2/sports/{sport}/{league}/standings, prochain match et repli résultats par scoreboard daté (site.api.espn.com renvoie 403, utiliser site.web.api.espn.com). Entraînement non publié par ESPN : recherche actualités « club entraînement » filtrée titre + pertinence (2 jetons) + 7 derniers jours, sinon blocage chiffré nommé avec lien source. Recette Parc des Princes : 1 club retenu (Paris Saint-Germain FC), prochain match Lens 03/01/2027 19:45 UTC, classement 1er/35 pts/14 matchs, 5 derniers résultats sur 14, clic club ouvre Q483020. Stade de France : France football et France rugby résolues, Team Vitality sans équipe ESPN avec blocage chiffré. nbval 100/100 : stades-wikidata-clubs (1500 lignes), espn-evenements (182), espn-classements (234).
