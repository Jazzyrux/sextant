# RUNLOG — Volume 05 (ATLAS / STARNET)

Date de la passe : 8 décembre 2026. Source : `vol-05.txt`, 48 378 octets, PDF pages 78 à 97 (document pages 1/20 à 20/20). Périmètre respecté : `obsidian/volumes/vol-05/` et ce RUNLOG uniquement.

## Ce que la passe a fait

1. **Lecture intégrale, sans troncature.** Le texte a été lu en cinq blocs de quatre pages : 78-81, 82-85, 86-89, 90-93, 94-97. Chaque bloc a rendu, page par page, l'idée, les chiffres et identifiants verbatim, les définitions, ce qui est décidé ou proposé, ce qui reste ouvert et l'engagement créé. Aucun passage n'a été coupé ni remplacé par un résumé.
2. **Contrôle de la pagination.** Le pied de page de chaque page (« Page n / 20 ») a été recoupé avec le marqueur PDF : PDF = n + 77. Les 20 pages sont : 78 couverture, 79 sommaire, 80 à 97 contenu.
3. **Découpage en sections.** Le volume contient 22 sections. Une note par section a été produite (22 notes). L'ouverture non numérotée (p. 80) est intégrée à la note de la section 1. Les pages de transition sont rattachées aux deux ou trois sections concernées ; aucune page n'est perdue dans une note fourre-tout.
4. **Rédaction et fusion.** 22 notes de section, `00-index.md`, `TACHES.md`, `COUVERTURE.md` et ce RUNLOG. Les notes sont en français, avec un bloc YAML (`volume`, `section`, `pages_source`, `statut: proposition`, `theme`) et un détail page par page.
5. **Vérification de rattachement.** Chaque affirmation des notes renvoie à une page PDF. Les citations sont entre guillemets. Les montants sont recopiés tels quels, avec leur page. Aucun revenu n'a été calculé. Les pages de service (78, 79) sont déclarées comme telles.
6. **Tâches.** 55 actions déduites du texte, avec section d'origine, page, dépendance et risque. Chacune reprend une règle, un livrable ou une étape écrite ; aucune n'est inventée.
7. **Couverture.** Tableau des 20 pages, une par une, avec la ou les notes qui les couvrent et une ligne sur ce que dit la page.

## Équipe et rôles

- **Lecteurs de page (5).** Un lecteur par bloc de quatre pages : 78-81, 82-85, 86-89, 90-93, 94-97. Chacun a rendu un rapport page par page, avec citations et chiffres verbatim. Le lecteur du bloc 94-97 a dépassé sa consigne : il a produit un premier jeu de fichiers locaux au lieu d'un rapport. L'éditeur a repris ce brouillon, l'a confronté page par page au texte et l'a corrigé ; aucun autre lecteur n'a écrit de fichier.
- **Éditeur (1).** Fusion en 22 notes de section, sans perdre de page. Les pages de transition (81, 82, 83, 84, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96) sont rattachées aux sections concernées.
- **Vérificateur (1).** Contrôle du rattachement de chaque note à une page. Cinq défauts ont été corrigés après contrôle :
  - `00-index.md` : les objectifs de 100 M / 100 M / 200 M USD et la mention d'hypothèse de planification renvoyaient au sommaire (p. 79), qui ne porte aucun de ces textes ; les renvois pointent maintenant vers la p. 80, et la mention « hypothèses » vers les p. 87 et 97.
  - `00-index.md` : le titre « Les trois décisions structurantes » est remplacé par « Points structurants », car le texte ne qualifie de « Décision structurante » que celle de la p. 80.
  - `TACHES.md` : T01 renvoie à l'ouverture (p. 80), et non à la section 1, pour le périmètre de consolidation.
  - `11-trois-scenarios.md` : la formule « bornent l'effort commercial » est remplacée par la formulation du texte (estimer les capacités nécessaires et les sensibilités).
  - `13-couts-a-couvrir.md` : la contribution de 210 USD, le CAC de 2 520 USD, les 13,608 M USD et le solde de 6,392 M USD sont sur la p. 90, pas sur la p. 91.
- **Limite de la vérification.** Aucun second agent n'a joué le rôle de vérificateur indépendant : le contrôle a été fait par relecture de chaque page contre sa note. Les références primaires n'ont pas été ouvertes en ligne.

## Vérifications faites

- 20 lignes de pages dans `COUVERTURE.md` pour 20 pages attendues (78 à 97) ; aucune page sans note ; 2 pages de service déclarées.
- 25 fichiers dans `obsidian/volumes/vol-05/` : index, 22 notes de section, TACHES, COUVERTURE ; plus ce RUNLOG, soit 26 fichiers.
- 55 cases à cocher dans `TACHES.md`.
- Liens wikilinks : toutes les cibles existent dans `obsidian/volumes/vol-05/` ; le RUNLOG est lié depuis l'index.
- Chiffres sensibles relus dans la source : 100 M / 100 M / 200 M USD, horizon 5-7 ans ; 12 000 × 300 × 12 = 43,2 M ; 120 × 250 000 = 30,0 M ; 300 × 60 000 = 18,0 M ; 88 000 × 100 = 8,8 M ; total 100,0 M ; scénarios 46,4 M et 144,85 M ; 12 000 comptes, 20 %, 2 400 remplacements, 5 400 acquisitions, 36 000 opportunités, 30 % / 50 %, 3 000 par mois, 144 000 mois-clients, 13 500 équivalents ; marges 70/65/60/35 %, coûts 12,96 / 10,50 / 7,20 / 5,72 et 36,38 M, plafonds 90 / 87 500 / 24 000 / 65 USD, marge 63,62 M, postes 22/20/8 M, solde 13,62 M, contribution 210 USD, CAC 2 520 USD, 13,608 M et 6,392 M ; 60/25/15 % ; paliers 1, 10, 30, 100 M USD ; manifeste 100000000.
- Aucun chiffre nouveau n'a été calculé ni ajouté. Les seules opérations reproduites sont celles écrites dans le document.
- Contrôle de transfert : la taille de chacun des 25 fichiers poussés a été comparée à la taille du fichier local ; aucun écart. `TACHES.md` a en plus été comparé octet par octet après téléchargement depuis la branche : identique (18 107 octets).

## Ce que la passe a écarté, et pourquoi

- **La couverture (p. 78) et le sommaire (p. 79) n'ont pas de note de section.** Ce sont des pages de service ; leurs mentions sont reprises dans l'index.
- **Les six références primaires ne sont pas ouvertes ni vérifiées en ligne.** Le volume les cite ; la passe ne les valide pas. Elles sont recopiées à la p. 97 et marquées « non vérifiées en ligne ».
- **Les renvois aux volumes 02 et 06 ne sont pas traités.** Le volume 05 les mentionne (connecteurs, organisation des cellules, second moteur) ; aucun autre volume n'a été lu, pour ne pas franchir le périmètre.
- **Aucun élément du dossier n'est présenté comme déployé.** Le document est une proposition ; toutes les notes portent `statut: proposition`.
- **Aucune campagne, aucun envoi, aucun contrat n'est activé.** Le texte le dit lui-même (p. 85, p. 86).
- **Le code de l'application, les tests et les données n'ont pas été touchés.** Seuls les fichiers listés ci-dessous ont été créés.

## Ce qui reste ouvert dans le volume

- Service d'exécution réellement utilisé par Starnet (p. 81, p. 97).
- Première mission payante, budget initial, responsables humains et pays à accès exploitable (p. 97).
- Politique budgétaire et adaptateur d'identité, encore `to_be_assigned` et `to_be_verified` (p. 96).
- Prix, quotas et coûts réels des quatre offres (p. 86, p. 90).
- Résolution de l'écart entre 12 000 et 13 500 équivalents année pleine (p. 89).
- Traitement comptable des futurs contrats (p. 88).

## Commit et push

- Fichiers : `obsidian/volumes/vol-05/` (25 fichiers) et `obsidian/RUNLOG-vol-05.md`, soit 26 fichiers.
- Aucun autre fichier du dépôt n'est inclus. Aucun token n'est écrit dans un fichier ni dans la configuration.
- Branche : `freebuff/vol-05-etude`, créée depuis `main` avec l'accès GitHub connecté du projet (`Jazzyrux/sextant`).
- Pull request : **#6**, « Étude du volume 05 — Starnet et commercialisation », ouverte vers `main`.
- Fusion sur `main` : **réussie**. Pull request #6 fusionnée le 8 décembre 2026 ; commit de fusion `8c0ae3b770c84c69f50233f43217527ac0cab738`.
