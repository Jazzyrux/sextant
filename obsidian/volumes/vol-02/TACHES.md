---
volume: 02
titre: "Tâches déduites du volume 02"
statut: proposition
theme: "Actions déductibles, dépendances et risques"
---

# Tâches déduites du volume 02

Chaque tâche est déductible d'une phrase du volume. La colonne Section donne la rubrique d'origine et la page interne. Aucune tâche n'ajoute d'objectif absent du texte. Le risque est apprécié ainsi : **élevé** = engage une promesse, une donnée ou une dépense ; **moyen** = structure une équipe ou un contrat ; **faible** = documentation ou vérification bornée.

## Section 1 — Mandat et décisions (p3)

- [ ] Auditer l'installation Starnet et OpenClaw avant de retenir un orchestrateur — Section 1, p3 — Dépend de : accès à l'installation réelle — Risque : élevé
- [ ] Vérifier la séparation réelle des stockages de plugins entre agents — Section 1, p3 — Dépend de : audit de l'installation — Risque : élevé
- [ ] Écrire le registre des six décisions de conception et de leurs conséquences — Section 1, p3 — Dépend de : aucune — Risque : moyen
- [ ] Retenir une mission pilote par preuve (entretiens, accès aux données, achat ou usage réel) — Section 1, p3 — Dépend de : accès aux données — Risque : élevé
- [ ] Décider le pays pilote (hypothèse Australie et activités nautiques) — Section 1, p3 — Dépend de : mission pilote — Risque : élevé

## Section 2 — Organisation et responsabilités (p4–p8)

- [ ] Écrire la politique qui relie chaque identité à des ressources, opérations, limites et durées — Section 2.1, p5 — Dépend de : inventaire Starnet — Risque : élevé
- [ ] Nommer les responsables humains : programme, produit, technique, astreinte — Section 2.2, p5–p7 — Dépend de : décision d'organisation — Risque : élevé
- [ ] Écrire la matrice des mandats : entrées, sorties, indicateurs, droits, limites — Section 2.2, p5–p7 — Dépend de : responsables nommés — Risque : moyen
- [ ] Créer pour chaque agent la mémoire privée, l'historique de décisions et la liste de missions — Section 2.3, p7 — Dépend de : politiques d'accès — Risque : moyen
- [ ] Écrire les critères de validation préalable des cellules VEN-XX et le rôle habilité hors enveloppe — Section 2.4, p7 — Dépend de : budgets de cellules — Risque : élevé
- [ ] Provisionner des identifiants séparés et révocables par cellule — Section 2.4, p7 — Dépend de : critères de création — Risque : élevé
- [ ] Porter account_id, venture_id, mission_id et périmètre d'accès sur le bus, avec quotas par compte et par VEN-XX — Section 2.4, p7–p8 — Dépend de : identifiants par cellule — Risque : moyen
- [ ] Écrire la recette des tâches représentatives pour tout remplacement de modèle — Section 2.3, p7 — Dépend de : jeux de recette — Risque : moyen
- [ ] Écrire la procédure de désactivation d'agent avec conservation de l'historique et réattribution des missions — Section 2.3, p7 — Dépend de : liste de missions — Risque : moyen

## Section 3 — Cockpit (p8–p9)

- [ ] Écrire le modèle complet de LayerSpec avec ses champs obligatoires — Section 3.1, p8 — Dépend de : question utilisateur servie — Risque : moyen
- [ ] Construire les jeux de référence et la détection de régression d'interprétation — Section 3.2, p8 — Dépend de : couches candidates — Risque : moyen
- [ ] Fixer les seuils d'alerte et le budget de performance de chaque couche — Section 3.1, p8 — Dépend de : mesures de source — Risque : moyen
- [ ] Décider la politique de conservation des vues connues au moment d'une décision — Section 3.3, p9 — Dépend de : décision de droits — Risque : élevé
- [ ] Tester la compatibilité temporelle, géographique et sémantique avant chaque croisement — Section 3.3, p8 — Dépend de : LS publiées — Risque : moyen
- [ ] Exiger un exemple de décision avant d'ouvrir une couche à un usage commercial — Section 3.1, p8 — Dépend de : mission pilote — Risque : élevé

## Section 4 — Portefeuille de couches (p9–p10)

- [ ] Qualifier les droits des seize familles, usage par usage — Section 4, p9–p10 — Dépend de : contrats fournisseurs — Risque : élevé
- [ ] Décider le socle de six familles du premier pays : géographie, établissements, services nautiques, météo, missions et résultats — Section 4, p10 — Dépend de : pays pilote — Risque : élevé
- [ ] Tester la conformité réelle des services OGC API Features et STAC retenus — Section 4, p10 — Dépend de : services candidats — Risque : moyen
- [ ] Fixer le rythme utile réel de chaque famille après observation des sources — Section 4, p9 — Dépend de : deux cycles d'observation — Risque : moyen

## Section 5 — Équipes pays (p10–p12)

- [ ] Écrire la matrice de droits type par pays, avec points non résolus — Section 5.1, p10 — Dépend de : licences locales — Risque : élevé
- [ ] Constituer le jeu de référence d'identité annoté de chaque pays — Section 5.1, p11 — Dépend de : données locales — Risque : moyen
- [ ] Vérifier deux cycles d'observation complets avant toute promesse de fraîcheur — Section 5.2, p11 — Dépend de : sources en place — Risque : élevé
- [ ] Décider le passage à trois à cinq pays sur les quatre critères : identité portable, recette localisée, coût marginal, responsable humain — Section 5.2, p11 — Dépend de : pilote prouvé — Risque : élevé
- [ ] Écrire la procédure de retrait d'un pays ou d'une couche principale — Section 5.2, p11 — Dépend de : contrat de couche — Risque : moyen
- [ ] Définir la file globale : priorités, quotas fournisseurs, partage de résultats entre tâches similaires — Section 5.3, p12 — Dépend de : plans d'exécution — Risque : moyen
- [ ] Écrire la délégation de signature et de communication externe de chaque cellule pays — Section 5.1, p11 — Dépend de : responsable nommé — Risque : élevé

## Section 6 — Découverte des sources et MCP (p12–p13)

- [ ] Tenir le registre des lacunes avec mission concernée et coût estimé de l'incertitude — Section 6.1, p12 — Dépend de : missions actives — Risque : moyen
- [ ] Choisir et geler une version MCP compatible, puis tester ses migrations — Section 6.1, p12 — Dépend de : audit technique — Risque : moyen
- [ ] Écrire la grille de notation : utilité 30 %, couverture 20 %, qualité 20 %, maintenabilité 15 %, économie 15 % — Section 6.4, p13 — Dépend de : critères éliminatoires — Risque : moyen
- [ ] Construire le harnais de tests adversariaux : secrets, accès, destination, hors mission — Section 6.3, p13 — Dépend de : bac à sable — Risque : élevé
- [ ] Écrire la procédure de dépréciation et de retrait d'un connecteur — Section 6.2, p13 — Dépend de : propriétaire du connecteur — Risque : moyen
- [ ] Séparer le chemin de lecture et le chemin d'action, avec objet Mission, cible, durée et budget — Section 6.3, p13 — Dépend de : politiques effectives — Risque : élevé
- [ ] Écrire la procédure de quarantaine applicable à tout état d'un candidat — Section 6.2, p13 — Dépend de : registre des candidats — Risque : moyen

## Section 7 — Chaîne de données (p14)

- [ ] Écrire le schéma de provenance et le produire pour chaque transformation — Section 7, p14 — Dépend de : chaîne DV — Risque : moyen
- [ ] Écrire les cas de recette d'identité : homonymes, changements d'exploitant, établissements multiples — Section 7, p14 — Dépend de : règles locales — Risque : élevé
- [ ] Fixer les seuils de complétude et de précision par LS et par mission — Section 7, p14 — Dépend de : deux cycles d'observation — Risque : élevé
- [ ] Prouver l'idempotence des reprises et la propagation des retraits de droits aux caches et produits dérivés — Section 7, p14 — Dépend de : chaîne en test — Risque : élevé
- [ ] Ouvrir le premier backlog de cinq cibles, chacune avec propriétaire et usage mesurable — Section 6.4 et 7, p14 — Dépend de : pays pilote — Risque : moyen

## Section 8 — Équipes de développement (p15–p16)

- [ ] Décrire la boucle produit entre découverte, données, laboratoire, commercial, cockpit et ML — Section 8, p15 — Dépend de : interfaces des volumes 03 à 05 — Risque : moyen
- [ ] Nommer les titulaires des deux rôles additionnels : ATL-DATA-PIPELINES et ATL-DEV-QA — Section 8, p15–p16 — Dépend de : décision d'organisation — Risque : moyen
- [ ] Définir les jeux de référence et la notion d'erreur importante échappée — Section 8, p16 — Dépend de : couches candidates — Risque : moyen
- [ ] Séparer les identifiants de développement et de production de chaque domaine — Section 8, p15 — Dépend de : inventaire Starnet — Risque : élevé

## Section 9 — Infrastructure et déploiement (p16–p17)

- [ ] Inventorier Starnet et figer le socle du prototype — Section 9.1, p16 — Dépend de : accès à l'installation — Risque : élevé
- [ ] Tester le bac à sable OpenClaw : montages, réseau, secrets, sorties — Section 9.1, p16 — Dépend de : socle choisi — Risque : élevé
- [ ] Provisionner les permissions des six environnements, avec preuve de révocation — Section 9.2, p16 — Dépend de : politiques effectives — Risque : élevé
- [ ] Monter la chaîne CI/CD : artefact immuable, provenance, REL complet — Section 9.2, p16 — Dépend de : socle et tests — Risque : moyen
- [ ] Exécuter un exercice de restauration et mesurer la durée réelle — Section 9.3, p17 — Dépend de : sauvegardes en place — Risque : élevé
- [ ] Écrire la procédure de migration de schéma en quatre phases : ajout, migration, vérification, retrait — Section 9.2, p17 — Dépend de : CI/CD — Risque : moyen
- [ ] Écrire et appliquer les sept conditions de publication — Section 9.3, p17 — Dépend de : surveillance et retrait — Risque : élevé

## Section 10 — Exploitation et incidents (p17–p18)

- [ ] Écrire les quatre procédures d'incident, avec rôles et étapes nommées — Section 10.1 à 10.3, p17–p18 — Dépend de : astreinte nommée — Risque : élevé
- [ ] Fixer les objectifs de service par produit : disponibilité utile, fraîcheur, missions correctement servies — Section 10.4, p18 — Dépend de : mesures de service — Risque : élevé
- [ ] Écrire la règle de suspension des nouveautés et de reprise après correction — Section 10.4, p18 — Dépend de : budgets d'erreur définis — Risque : moyen
- [ ] Écrire la communication aux utilisateurs en cas de connecteur compromis — Section 10.2, p17 — Dépend de : responsables humains — Risque : élevé

## Section 11 — Coûts et métriques (p18–p19)

- [ ] Recueillir les contrats et factures réels qui fondent les tarifs — Section 11, p18 — Dépend de : fournisseurs retenus — Risque : moyen
- [ ] Mesurer le coût moyen par classe de mission — Section 11, p18 — Dépend de : missions exécutées — Risque : moyen
- [ ] Fixer les trois plafonds : mission, veille quotidienne, essais par candidat — Section 11, p19 — Dépend de : budget approuvé — Risque : élevé
- [ ] Construire le tableau de bord avec six mesures et un dénominateur incluant abandons — Section 11, p18 — Dépend de : instrumentations — Risque : moyen
- [ ] Nommer l'autorité qui suspend une file ou coupe une tâche optionnelle — Section 11, p19 — Dépend de : budget approuvé — Risque : moyen

## Section 12 — Backlog et jalons (p19–p20)

- [ ] Produire l'inventaire Starnet et la matrice des responsabilités (P0, 30 jours) — Section 12.1, p19 — Dépend de : accès à l'installation — Risque : élevé
- [ ] Démontrer l'isolation et la révocation des identités (P0) — Section 12.1, p19 — Dépend de : inventaire — Risque : élevé
- [ ] Écrire la recette du pilote avec les trois cas dégradés : données dégradées, annulation, erreur fournisseur — Section 12.2, p19 — Dépend de : mission pilote — Risque : moyen
- [ ] Montrer la mission de bout en bout dans un pays et mesurer le coût de service — Section 12.2, p19 — Dépend de : première chaîne — Risque : élevé
- [ ] Préparer la décision à 180 jours : familles à étendre, à corriger, à retirer — Section 12.2, p20 — Dépend de : P1 terminé — Risque : moyen
- [ ] Définir le contenu d'une cohorte de pays — Section 12.2, p20 — Dépend de : modèle pays portable — Risque : moyen

## Section 13 — Fiches et manifeste (p20–p21)

- [ ] Écrire les politiques référencées par le manifeste : trigger, tool, secret, network, budget — Section 13, p20 — Dépend de : politiques effectives — Risque : élevé
- [ ] Résoudre et appliquer les politiques du manifeste par des services réels avant toute exécution — Section 13, p20 — Dépend de : politiques écrites — Risque : élevé
- [ ] Écrire les manifestes des autres agents sur le modèle proposé — Section 13, p20 — Dépend de : matrice des mandats — Risque : moyen
- [ ] Rendre obligatoire la pièce justificative pour toute SourceCard et ConnectorCard — Section 13, p20 — Dépend de : registre de candidats — Risque : moyen

## Section 14 — Interfaces et décisions (p21–p22)

- [ ] Obtenir les cinq décisions humaines : périmètre Starnet, équipe, pays et mission, usages de données, enveloppe — Section 14, p21 — Dépend de : présentation du dossier — Risque : élevé
- [ ] Réaliser l'audit de l'existant : identité, orchestrateur, stockage, facturation, dépôts, supervision — Section 14, p21 — Dépend de : accès à Starnet — Risque : élevé
- [ ] Traduire les engagements du volume 05 en exigences explicites à financer — Section 14, p21 — Dépend de : niveau de service arrêté — Risque : élevé
- [ ] Tenir un registre des conditions d'arrêt et des réponses possibles — Section 14, p21 — Dépend de : décisions humaines — Risque : moyen

## Ce que le volume ne demande pas

- Aucun recrutement, aucune date calendaire et aucun montant ne sont prescrits (p15, p20). Les tâches ci-dessus ne les inventent pas.
- Aucune publication, aucune vente et aucun déploiement ne sont autorisés par le volume : il constate une proposition (p1, p3).
