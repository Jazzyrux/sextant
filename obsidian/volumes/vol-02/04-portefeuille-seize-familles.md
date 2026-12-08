---
volume: 02
section: 4
titre: "Portefeuille de seize familles de couches"
pages_source: [9, 10]
pages_pdf: "28, 29"
statut: proposition
theme: "Seize familles de couches, rythmes utiles, droits à qualifier, socle initial"
---

# 4 — Portefeuille de seize familles de couches

Pages 9 (à partir du titre « 4 Portefeuille de seize familles de couches ») et 10 (jusqu'au titre « 5 Équipes pays »).

## Page 9 (PDF 28) — règles du catalogue et onze premières familles

**Idée.** La page pose les règles du portefeuille : des rythmes utiles par famille, des droits évalués séparément, et une table de familles. Le portefeuille n'est pas une promesse de disponibilité mondiale.

**Chiffres et noms.** « Seize familles » au total. Sept droits évalués séparément : « consultation, cache, affichage, enrichissement, redistribution, entraînement et usage commercial ». Familles 1 à 11 sur cette page :

| Famille | Données et rythme utile proposé | Droits et limites à qualifier |
| --- | --- | --- |
| Géographie de référence | Routes, relief, adresses, limites ; jours à mois | Licence par base et attribution ; géométries dérivées |
| Bâtiments et parcelles | Emprises, usages, cadastre ; semaines à mois | Restrictions territoriales ; propriétaire seulement si usage autorisé |
| Entreprises et établissements | Registres, activité, sites ; quotidien à mensuel | Société distincte de l'établissement ; redistribution contractuelle |
| Capacités et disponibilités | Services, stocks, créneaux ; minutes ou requête directe | Données partenaires ; réservation séparée de consultation |
| Mobilité terrestre | Horaires, trafic, accessibilité ; minutes à jours | Couverture locale ; flux temps réel sous conditions |
| Maritime et ports | Infrastructures, services, positions autorisées ; minutes à mois | Licences des positions ; trous de réception visibles |
| Aviation et logistique | Infrastructures et opérations accessibles ; minutes à jours | Droits commerciaux et couverture fournisseur |
| Météo et aléas | Observations, prévisions, alertes ; minutes à heures | Prévision distincte d'observation ; attribution et zone de validité |
| Observation terrestre | Imagerie, relief et produits dérivés ; acquisitions disponibles | Conditions par collection ; nuages et résolution explicites |
| Énergie et réseaux | Infrastructures, production, disponibilité ; minutes à mois | Granularité autorisée ; ne pas inférer un accès opérationnel |
| Immobilier et projets | Annonces, permis, transactions publiées ; jours à mois | Annonce distincte de vente ; durée de conservation |

**Définitions.** « Les rythmes ci-dessous sont des objectifs de produit à ajuster aux sources. Ils ne décrivent pas une disponibilité mondiale acquise. » Et : « Une couche peu changeante peut être fiable avec une mise à jour mensuelle ; un stock commercial exige souvent une vérification au moment de l'action. »

**Décidé.** Un catalogue de seize familles est retenu comme cible. Chaque famille porte un rythme utile et une liste de droits et limites à qualifier. Les droits sont évalués usage par usage, jamais en bloc.

**Ouvert.** Aucun fournisseur, aucune licence et aucun prix ne sont nommés. Les rythmes sont à ajuster aux sources réelles.

**Engagement.** Une couche ne peut entrer au catalogue qu'avec un rythme utile assumé et des droits qualifiés par usage.

## Page 10 (PDF 29) — cinq familles suivantes, socle initial, standards

**Idée.** La page termine la table, choisit un socle de lancement et cadre l'usage de deux standards ouverts.

**Chiffres et noms.** Familles 12 à 16 (la table est précédée d'un nouvel en-tête de colonnes à la coupure de page) :

| Famille | Données et rythme utile proposé | Droits et limites à qualifier |
| --- | --- | --- |
| Emploi et compétences | Offres, qualifications, disponibilités consenties ; jours | Données professionnelles limitées au besoin de mission |
| Commerce et production | Catalogues, capacités, délais, devis ; minutes à semaines | Droits partenaires ; conditions commerciales versionnées |
| Économie et échanges | Séries agrégées, commerce, investissements ; jours à trimestres | Révisions statistiques ; absence de transactions privées universelles |
| Événements et contraintes | Événements publics, travaux, règles applicables ; heures à mois | Sources d'autorité ; périmètre et dates d'effet |
| Missions et résultats | Intentions, engagements, coûts, preuves ; événementiel | Accès par compte et projet ; confidentialité contractuelle |

Socle proposé : « géographie, établissements, services nautiques, météo, missions et résultats » — six familles. Standards : STAC Community Standard version 1.1, édition OGC publiée « le 14 octobre 2025 » [6] ; OGC API Features, partie Core en lecture [7].

**Définitions.** STAC : « un modèle documenté d'objets, collections et actifs géospatiaux, avec métadonnées temporelles et de licence ». Limite posée : « Ce standard aide à décrire les actifs, sans conférer les droits d'utiliser leurs fichiers. » OGC API Features : « un cadre d'accès aux entités géographiques », dont la « partie Core » porte sur la lecture. Limite : « ATLAS ne doit pas supposer qu'une interface conforme autorise une modification. »

**Décidé.** « Le premier pays ne lance pas les seize familles. » Le socle de lancement est fixé à six familles. « Les autres couches entrent lorsqu'un usage vérifié justifie leur coût. » La conformité d'un service OGC reste « un test d'intégration », jamais une présomption.

**Ouvert.** Le choix des fournisseurs du socle n'est pas fait. La conformité réelle des services candidats n'est pas testée. L'ordre d'entrée des dix familles restantes n'est pas donné.

**Engagement.** Toute couche hors socle doit démontrer un usage vérifié et un coût justifié avant d'être ouverte. Toute intégration doit être testée, y compris quand elle se réclame d'un standard.

## Ce que la section laisse à faire

- Qualifier les droits des six familles du socle, usage par usage (p10).
- Tester la conformité des services OGC et STAC retenus (p10).
- Fixer le rythme utile réel de chaque famille après observation des sources (p9).
