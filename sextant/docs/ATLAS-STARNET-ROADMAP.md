# Feuille de route ATLAS / StarNet

Source : `ATLAS_STARNET_Dossier_complet 1.pdf`, dossier préparé pour Jules Riva
le **25 novembre 2026**, volumes 01 à 06. Le texte extrait est conservé dans
`docs/ATLAS-STARNET-DOSSIER.txt` et dans
`.starnet-workspace/roadmaps/ATLAS-STARNET-DOSSIER.txt` pour les agents.

> Le dossier est une **proposition de conception**. Il ne constate aucun
> déploiement réalisé. Les identifiants, budgets et interfaces restent à
> raccorder à l’environnement réel. Une phase n’est pas « livrée » parce qu’elle
> est écrite ici.

## La chaîne du premier résultat

Le premier résultat attendu est une chaîne complète :

1. une demande utilisateur précise ;
2. une couche utile ;
3. des données sourcées ;
4. une mission mesurable ;
5. un retour d’expérience.

L’Australie et les activités nautiques sont une **hypothèse de terrain** du
dossier, pas une mission choisie : le choix final dépend de l’accès aux données,
d’entretiens avec les opérateurs et d’une mission réellement achetée ou utilisée.

## Phases

| Phase | Fenêtre | Porte de passage |
| --- | --- | --- |
| **P0 — Inventaire et mission pilote** | 0–30 jours | dossier exécutable, dépendances connues, mission et contrats de couche |
| **P1 — Première chaîne dans un pays** | 31–90 jours | mission de bout en bout avec données dégradées, annulation et erreur fournisseur |
| **P2 — Pilote stabilisé** | 3–6 mois | pilote payant ou contractuellement engagé ; trois à cinq pays si les conditions sont remplies |
| **P3 — Extension en cohortes** | 6–18 mois | vingt pays, support et indépendance des régions, contribution de chaque couche mesurée |
| **P4 — Réseau international** | 18–36 mois et au-delà | niveaux de service explicites, partenaires qualifiés |

## P0 — ce qui doit tourner maintenant

| Action | Propriétaire | Preuve attendue | État |
| --- | --- | --- | --- |
| Inventaire StarNet et matrice des responsabilités | NOVA + cockpit | `GET /api/starnet/chantier` : 14/14 contrôles | **live** |
| Choisir la mission pilote et écrire son contrat de couche | NOVA + cellule pays | fiche mission avec demande, couche, sources, critère, budget, arrêt | ready |
| Identités et politiques effectives | Forge + revue | isolation et révocation démontrées | ready |
| Candidats de données et recette | Équipes d’intégration + unités pays | preuve et décision par candidat | ready |

## Les six volumes

| Volume | Rôle |
| --- | --- |
| 01 | Vision produit et programme de validation |
| 02 | Organisation, cockpit, couches, sources, qualité, infrastructure, backlog |
| 03 | Laboratoire, études, recherches et simulations |
| 04 | Intelligence du monde et apprentissage continu |
| 05 | Intégration et commercialisation de l’outil |
| 06 | Réseau indépendant d’exploitation |

## Le contrat des agents

La feuille de route est lisible par l’outil StarNet **`sextant_roadmap`**
(quand le terminal du plugin est placé dans la salle) ou par
`GET /api/starnet/roadmap`. Chaque agent doit :

- la lire avant de proposer une action ;
- ne jamais annoncer une phase comme livrée sans mesure ;
- produire soit une **preuve mesurée**, soit une **absence nommée** ;
- laisser une décision engageante à un responsable humain ;
- distinguer une donnée observée, une estimation et une hypothèse.

Un plan sans livrable n’est pas un résultat. Le pilotage commence par
l’inventaire — déjà vivant — puis par la fiche de la première mission pilote.
