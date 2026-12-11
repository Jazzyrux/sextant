---
date: 2026-12-11
session: "freebuff/d5b088bd90e3d891956b0d20"
sujet: "Une liste de sanctions n'a pas de coordonnées : des fiches, pas des points"
type: decision
notes: "[[CONTEXTE]], [[INDEX]]"
source: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/ ; https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv ; https://search-uk-sanctions-list.service.gov.uk/"
statut: apprentissage
---

# Une liste de sanctions n'a pas de coordonnées : des fiches, pas des points

La UK Sanctions List (FCDO, OGL v3) publie 59 032 lignes pour 6 475 identifiants : nom, type de désignation, régime, date de désignation, date de mise à jour, adresse, IMO — et aucune latitude ni longitude. La couche `sanctions` ne dessine donc rien sur le globe : elle porte des fiches, et `located` reste à 0. Placer une personne sanctionnée au centre de son pays d'adresse aurait inventé une position que la source ne publie pas ; la doctrine du dépôt l'interdit.

Le lecteur CSV est celui du dépôt, étendu une seule fois : `readCsvByHeader` lit les colonnes par leurs en-têtes nommés, prend la ligne qui en nomme le plus comme en-tête (une ligne « Report Date: … » au-dessus reste une métadonnée), nomme toute colonne absente au lieu de rendre une colonne vide, laisse un champ vide vide, et garde une fiche par identifiant (`uniqueBy`) parce que la liste répète une ligne par alias et par adresse. Une source tombée rend `count: null`, le code HTTP et l'heure de l'échec : jamais un zéro.

L'entrée `sanctions-uk` vit dans `LOCAL_ENTRIES` (`src/worldFeeds/registry.mjs`), hors du catalogue amont : elle entre dans `worldEntry` et donc dans `/api/world/read`, avec le même cache et les mêmes bornes, sans changer les 63 couches ni les 1 305 flux du catalogue. Son plafond est de 60 Mo, le CSV publié pesant 50,6 Mo.
