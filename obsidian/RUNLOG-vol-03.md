# RUNLOG — Volume 03 (ATLAS / STARNET)

Date de la passe : 8 décembre 2026. Source : `vol-03.txt`, 50 769 octets, PDF pages 42 à 59 (document pages 1/18 à 18/18). Périmètre respecté : `obsidian/volumes/vol-03/` et ce RUNLOG uniquement.

## Ce que la passe a fait

1. **Lecture intégrale, sans troncature.** Le texte a été lu en quatre blocs de pages, sans couper le texte : p. 42-46, p. 47-50, p. 51-54, p. 55-59. Chaque bloc a rendu, pour chaque page, l'idée, les chiffres et identifiants verbatim, les définitions, ce qui est décidé ou proposé, ce qui reste ouvert et l'engagement créé. Aucun passage n'a été écarté faute de place.
2. **Contrôle de la pagination.** Le pied de page de chaque page (« Page n / 18 ») a été recoupé avec le marqueur PDF : PDF = n + 41. Les 18 pages sont : 42 couverture, 43 sommaire, 44 à 59 contenu.
3. **Découpage en sections.** Le volume contient 19 sections. Une note par section a été produite, y compris pour les quatre cas travaillés (sections 10 à 13), afin qu'aucune page ne soit perdue dans une note fourre-tout.
4. **Rédaction et fusion.** 19 notes de section, `00-index.md`, `TACHES.md`, `COUVERTURE.md`, ce RUNLOG. Les notes sont en français, avec un bloc YAML (`volume`, `section`, `pages_source`, `statut: proposition`, `theme`) et un détail page par page.
5. **Vérification de rattachement.** Chaque affirmation des notes renvoie à une page PDF. Les citations sont entre guillemets. Les chiffres sont recopiés tels quels. Une page sans note n'existe pas ; les deux pages de service (42, 43) sont déclarées.
6. **Tâches.** 65 actions déduites du texte, avec section d'origine, page, dépendance et risque. Les actions ne sont pas inventées : chacune reprend une règle, un livrable ou une étape écrite.
7. **Couverture.** Tableau des 18 pages, une par une, avec la ou les notes qui les couvrent et une ligne sur ce que dit la page.

## Équipe et rôles

- **Lecteurs de page (4).** Un lecteur par bloc de 4 à 5 pages : p. 42-46, 47-50, 51-54, 55-59. Chacun a rendu un rapport page par page, avec citations et chiffres verbatim, sans écrire de fichier.
- **Éditeur (1).** Fusion en 19 notes de section, sans perdre de page ; les pages de transition (46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58) sont rattachées aux deux sections concernées.
- **Vérificateur (1).** Contrôle du rattachement de chaque note à une page. Quatre défauts ont été corrigés après contrôle :
  - p. 44 : la liste d'identifiants citait à tort SourceCard, DatasetVersion et ExperimentRun, qui n'apparaissent qu'à la p. 47 ;
  - T21 : l'origine renvoie maintenant aux champs de la p. 47 en plus de la distinction des dates de la p. 49 ;
  - T43 : dépendance corrigée de T37 (croisière) vers T18 (fiche RB), non justifiée par le texte ;
  - T50 : dépendance corrigée de T17 vers T65 (décisions humaines), et risque passé de faible à moyen.
  - La note 15 et T52 ne présentent plus l'ordre P0 → P1 comme une règle de la p. 56 : la phase 0-30 jours vient de la p. 58.

## Vérifications faites

- 18 lignes de pages dans `COUVERTURE.md` pour 18 pages attendues ; aucune page sans note.
- 22 fichiers de notes (index + 19 sections + TACHES + COUVERTURE) ; 65 cases à cocher.
- Liens wikilinks : toutes les cibles existent dans `obsidian/volumes/vol-03/` ; le RUNLOG est lié depuis l'index.
- Chiffres sensibles relus dans la source : 40 personnes, 3 000 AUD, 1 500 / 1 100 / 900 AUD, 2 600 / 2 400 AUD, 45 et 40 places ; 120 / 118 / 111 tâches, 94,1 %, 92,5 %, 97 % / 95 %, 120 → 85 minutes, 29,2 % ; 360 / 400 / 324 / 36 kWh, 50 / 45 / 40 kW ; 10 000 répétitions et 0,5 point ; 60 / 25 / 15 % ; 0,90 ; 85-95 % pour un effectif d'au moins 200 ; 80 % ; 20 heures CPU ; 3 à 5 pays ; 0-30, 31-90 jours et 3-6 mois.
- Aucun chiffre nouveau n'a été calculé ni ajouté. Les seules opérations reproduites sont celles du document (111/118, 111/120, 120→85, 360×0,9).
- Contrôle de transfert : la taille en octets de chaque fichier poussé a été comparée à la taille du fichier local. Aucun écart.

## Ce que la passe a écarté, et pourquoi

- **Le sommaire (p. 43) n'a pas de note de section.** C'est une page de service ; ses renvois sont repris dans l'index, sans contenu propre.
- **La couverture (p. 42) n'a pas de note de section.** Page de service ; ses mentions (titre, date, avertissement) sont reprises dans l'index.
- **Les dix références primaires ne sont pas ouvertes ni vérifiées en ligne.** Le volume les cite ; la passe ne les valide pas. Elles sont recopiées à la p. 59 et signalées comme non vérifiées. Le texte dit lui-même que leurs capacités documentées ne valident pas les performances ATLAS.
- **Les renvois aux volumes 05 et 06 ne sont pas traités.** Le volume 03 les mentionne (consolidation, activation des cellules) ; aucun autre volume n'a été lu, pour ne pas franchir le périmètre.
- **Aucune donnée réelle, aucun tarif, aucun nom de personne ou de pays n'est ajouté.** Le texte ne les donne pas. Les cas croisière, IA, port et portefeuille sont fictifs et le disent.
- **Aucun élément du dossier n'est présenté comme déployé.** Le document est une proposition ; toutes les notes portent `statut: proposition`.
- **Le code de l'application, les tests et les données n'ont pas été touchés.** Seuls les fichiers listés ci-dessous ont été créés.

## Ce qui reste ouvert dans le volume

- Identité du premier pays, des partenaires et des responsables nommés (p. 58).
- Tarifs des modèles et du calcul, plafonds par étude (p. 57-58).
- Valeur de la marge de non-infériorité (p. 53), définition des erreurs critiques (p. 57).
- Largeur des zones tampon et taille des intervalles de partition (p. 49).
- Accès réel aux données de marché, du port et de Destination Earth (p. 53-54).

## Commit et push

- Fichiers committés : `obsidian/volumes/vol-03/` (22 fichiers : index, 19 notes, TACHES, COUVERTURE) et `obsidian/RUNLOG-vol-03.md`, soit 23 fichiers.
- Aucun autre fichier du dépôt n'est inclus. Aucun token n'est écrit dans un fichier ni dans la configuration.
- Push : branche `vol-03-study` du dépôt GitHub `Jazzyrux/sextant`, créée depuis `main` avec l'accès GitHub connecté du projet. Commit final : voir le message de la passe. Le push a réussi ; la branche est visible sur GitHub.
