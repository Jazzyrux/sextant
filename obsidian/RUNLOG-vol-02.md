---
volume: 02
titre: "Journal de la passe — volume 02"
statut: proposition
theme: "Méthode, contrôles et écarts de la passe d'étude"
---

# RUNLOG — volume 02

## Objet de la passe

Étudier les 22 pages du volume 02 (« Conception équipes permanentes et déploiement mondial », pages PDF 20 à 41 du dossier complet) et en produire : une note par section, un index, une liste de tâches, un tableau de couverture et ce journal.

## Ce que la passe a fait

1. **Extraction.** Le texte du volume a été lu deux fois : par le document joint (`vol-02.txt`, 62 016 octets) et par une extraction indépendante du PDF réel (pypdf, pages 20 à 41, 60 962 caractères). Les deux lectures donnent le même contenu. La correspondance page interne = page PDF − 19 a été vérifiée sur les 22 pieds de page Page N / 22.
2. **Découpage.** Le volume a été découpé par page, jamais par troncature. Chaque page a été lue en entier, y compris les tableaux, le manifeste et la bibliographie.
3. **Lecture page par page.** Cinq blocs de lecture ont été constitués (p1–p5, p6–p10, p11–p14, p15–p18, p19–p22). Pour chaque page : idée, chiffres et noms, définitions, décidé, ouvert, engagement.
4. **Édition.** Les lectures ont été fusionnées en quatorze notes de section, une par rubrique du sommaire. Onze pages portent la fin d'une rubrique et le début de la suivante : elles sont relevées dans les deux notes concernées, sans perte.
5. **Vérification.** Chaque note a été confrontée au texte de ses pages. Les chiffres et les citations courtes ont été recherchés dans la source. Les renvois de page ont été contrôlés un par un (32 titres Page N (PDF N+19)).

## Écarts et points à savoir

- **`docs/TEAM-PLAYBOOK.md` et `.claude/skills/` ne sont pas présents dans l'espace de travail.** Le dépôt ne contient que le PDF du dossier. Les trois rôles décrits dans la demande ont donc été appliqués sans texte de playbook : cinq lecteurs de pages, une phase d'édition (fusion des lectures en notes), une phase de vérification (reprise des notes contre le texte source). Aucun rôle n'a été inventé au-delà de la demande.
- **Cinq lecteurs de pages ont travaillé en parallèle**, un par bloc : p1–p5, p6–p10, p11–p14, p15–p18, p19–p22. Chaque lecteur a rendu, pour chaque page de son bloc, l'idée, les chiffres, les définitions, le décidé, l'ouvert et l'engagement, avec des citations courtes.
- **La vérification a trouvé quatre erreurs, corrigées depuis.** (1) Le bus d'événements (account_id, venture_id, mission_id, périmètre d'accès) avait été placé en p8 : il est en fin de p7. (2) Le paragraphe 5.3 sur la file globale avait été placé en p12 : il est en p11. (3) Trois familles du portefeuille (Observation terrestre, Énergie et réseaux, Immobilier et projets) avaient été placées en p10 : elles sont en p9 ; la table se coupe donc après onze familles et p10 n'en porte que cinq. (4) La date du document, écrite 2025-11-25 dans l'index, a été corrigée en 2026-11-25. Les notes 02, 04, 05, `COUVERTURE.md` et `00-index.md` portent ces corrections.
- **Aucune note n'a été refusée.** Aucune affirmation des notes ne restait sans page d'attache après contrôle. Les points incertains sont marqués non vérifié : mise en page du sommaire (p2), conformité du manifeste à un format OpenClaw ou Starnet (p13, p20), contenu actuel des sources web au-delà du 25 novembre 2026 (p22).
- **Le volume ne donne aucun montant, aucun prix, aucune date calendaire et aucun effectif.** Aucune note n'en ajoute. Les seules valeurs numériques reproduites sont celles du texte : pondérations du score (30/20/20/15/15), seuil de revue budgétaire (80 %), objectifs de reprise (24 h / 4 h ; 15 min / 1 h), paliers de pays (1, 3 à 5, 20), jalons (30, 90, 180 jours ; 3 à 6, 6 à 18, 18 à 36 mois), paramètres du manifeste (1 tâche concurrente, revue à 30 jours), dates des sources (14 octobre 2025, 28 juillet 2026, 30 avril 2013, consultation du 25 novembre 2026).
- **Le sommaire est en partie illisible dans l'extraction.** Les numéros de page précèdent les titres de rubrique (par exemple `. . . 3 1 Mandat et décisions de conception`). La correspondance a été reconstruite et vérifiée sur les pieds de page réels : rubrique 1 → p3, 2 → p4, 3 → p8, 4 → p9, 5 → p10, 6 → p12, 7 → p14, 8 → p15, 9 → p16, 10 → p17, 11 → p18, 12 → p19, 13 → p20, 14 → p21, sources → p21. La mise en page exacte du PDF reste non vérifiée.
- **Deux légères imprécisions du document sont conservées telles quelles, sans correction.** Le sommaire annonce la rubrique 9 en p16 alors que son sous-titre 9.2 se poursuit en p16 et que 9.3 commence en p17 ; le texte de chaque page est noté à sa place réelle. Les renvois aux volumes 03 à 06 sont ceux du document, non vérifiés ici.

## Ce que la passe a écarté, et pourquoi

- **Toute synthèse interprétative hors texte.** Aucune recommandation, aucun avis, aucune priorisation personnelle n'a été ajouté aux notes. Les notes disent ce que la page dit.
- **Les affirmations des sources web citées par le volume** (MCP, OpenClaw, OGC, W3C, SLSA, Google SRE). Le volume les cite ; la passe ne les a pas rouvertes. Elles restent non vérifié au-delà de la date de consultation du 25 novembre 2026.
- **Les volumes 01, 03, 04, 05 et 06.** Ils sont hors périmètre. Les renvois du volume 02 vers ces volumes sont signalés comme renvois, jamais remplis.
- **Le code, les tests et les données de l'application.** Non touchés. La passe n'a produit que des fichiers Markdown dans `obsidian/volumes/vol-02/` et ce journal.
- **Un fichier de travail temporaire** (`.lectures/source-extract.txt`, copie de l'extraction du PDF pour la lecture page par page) a été supprimé avant le commit. Il n'est pas livré.

## État Git de la passe

- Commit `00d0f95` : 18 fichiers, uniquement `obsidian/volumes/vol-02/` et ce journal. Aucun fichier de code, de test ou de données n'est touché.
- `git pull --rebase` et `git push` échouent : ce dépôt de travail n'a aucun remote configuré. Le push n'a donc pas eu lieu, et rien n'est publié.

## Livrables

| Fichier | Contenu |
| --- | --- |
| `00-index.md` | Plan du volume, 14 sections reliées par wikilink, repères de lecture |
| `01` à `14` | Quatorze notes de section, une par rubrique, détail page par page |
| `TACHES.md` | 77 tâches déduites du texte, avec section d'origine, dépendance et risque |
| `COUVERTURE.md` | 22 pages listées une par une, note de couverture et contenu |
| `RUNLOG-vol-02.md` | Ce journal |

## Contrôles passés

- Couverture : 22 pages internes, 22 lignes dans `COUVERTURE.md`, aucune page manquante, aucune page vide.
- Notes : 14 notes de section, plus l'index, les tâches et la couverture.
- Front matter : chaque note de section porte `volume`, `section`, `pages_source`, `statut: proposition` et `theme`.
- Chiffres : chaque valeur citée dans les notes a été retrouvée dans le texte du volume (recherche littérale sur la source extraite).
- Citations : les 381 citations courtes des notes ont été comparées à la source, caractère par caractère après normalisation des espaces. Toutes ont été retrouvées. Une citation qui traversait une coupure de page (la phrase « À cent » en bas de p19, « quatre-vingts jours » en haut de p20) a été rattachée aux deux pages concernées.
- Ancrage : pour chaque bloc Page N (PDF N+19), les citations du bloc ont été recherchées dans la page PDF déclarée, avec une tolérance d'une page pour les phrases qui débordent d'une page à l'autre. Aucun bloc non rattaché.
