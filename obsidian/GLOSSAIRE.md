---
titre: "Glossaire commun du coffre"
type: glossaire
statut: proposition
date_creation: "2026-12-09"
tenue: "toute note de profondeur ajoute ou corrige un terme ici, avec sa page"
---

# Glossaire commun

Un seul glossaire pour les six volumes. Un terme qui change de sens d'un volume à l'autre est
un défaut du coffre, pas une nuance. Chaque entrée donne : le terme, une définition d'une
phrase, le volume et la page qui la portent, et les variantes interdites.

## Règle de tenue

1. **Un terme, une entrée.** Une note de profondeur qui emploie un terme absent l'ajoute ici
   dans la même passe, avec sa page source. Pas de glossaire par volume.
2. **Page obligatoire.** Une définition sans volume et sans page se supprime. Une définition
   reprise du dossier se cite entre guillemets, avec la page.
3. **Correction, pas réécriture silencieuse.** Si une page contredit une entrée, on garde les
   deux lignes, datées, avec la mention « divergence : V0N p. N contre V0M p. M ». C'est une
   question à trancher, jamais une suppression.
4. **Le glossaire ne décide pas.** Il enregistre l'usage du dossier. Une décision se prend dans
   une entrée d'apprentissage de type `decision`, avec `coffre_apprendre`.
5. **Contrôle.** La commande `node mcp/sextant-3d/apprentissages-index.mjs` ne couvre pas le
   glossaire ; une note de profondeur est refusée par `node mcp/sextant-3d/profondeur.mjs`
   si elle ne renvoie pas à [[GLOSSAIRE]].

## Termes

| Terme | Définition | Source |
| --- | --- | --- |
| **ATLAS** | Infrastructure de coordination du monde réel : découvrir le réalisable, assembler les acteurs, coordonner leurs engagements jusqu'à un résultat vérifiable. | V01 p. 1 |
| **STARNET / STN-VENTURES** | Réseau d'exploitation indépendant de la plateforme ATLAS, avec ses propres comptes, objectifs et droits. | V05 §3, p. 82-83 |
| **ATLAS Missions** | Premier produit : une prestation commerciale à plusieurs ressources et fournisseurs. | V01 §2, p. 3 |
| **Mission complète** | Unité de mesure de la différenciation : travail humain restant, dépendances résolues, engagements obtenus, résultat livré. | V01 §1, p. 2 |
| **Terrain concurrentiel actif** | Capacité déjà proposée par un concurrent — ici une carte conversationnelle avec boutons d'action. Ne désigne aucune part de marché. | V01 §1, p. 2 |
| **Observations / estimations** | Distinction entre ce qui est observé et ce qui est estimé ; God's Eye View la pratique sur son site officiel. | V01 §1, p. 2 |
| **Niveaux** | Grille en cinq questions : Connaissance, Disponibilité, Faisabilité, Coordination, Réalisation. | V01 §1, p. 2 |
| **Agent permanent** | Identité durable, mandat versionné, mémoire propre, sessions attribuables, accès contrôlés ; se réveille sur événement, échéance ou mission. | V02 §1, p. 3 |
| **Mandat** | Autorisation écrite et versionnée ; elle ne s'étend pas par un texte Internet, un document client ou un message entre agents. | V05 §4, p. 83 |
| **Couche** | Contenu géographique ou thématique qualifié, possédé par le cockpit et rattaché à un contrat de couche. | V02 §3-4, p. 8-9 |
| **SourceCard (SC)** | Fiche d'une source : provenance, droits, qualité, état de vérification. | V04 §10, p. 12-13 |
| **DatasetVersion (DV)** | Version figée d'un jeu de données, rattachée à ses sources et à ses droits. | V04 §10, p. 12-13 |
| **ExperimentRun** | Exécution d'une étude avec protocole préenregistré et résultat interprétable. | V04 §10, p. 12-13 |
| **ModelCandidate** | Modèle proposé, évalué hors production ; il ne devient pas seul un modèle servi. | V04 §10, p. 12-13 |
| **ReleaseBundle (REL)** | Ensemble de versions publié ensemble, permettant de reproduire un résultat. | V04 §10, p. 12-13 |
| **RB** | Demande de travail entrante d'une couche ou d'un client ; unité d'entrée du cockpit. | V03 §19, p. 17 |
| **GUE** | Guiché Único da Empresa, registre d'entreprise angolais ; sigle hors du coffre, présent dans `chain/AO/`. | V01, note `RUNLOG` ; `chain/AO/` |
| **Pages de service** | Couverture et sommaire d'un volume : elles nomment et planifient, elles ne portent pas de contenu de section. | CONTEXTE §6, p. 42-43, 60-61, 78-79, 98-99 |
| **statut : proposition** | Marqueur de toutes les notes : le dossier ne constate aucun déploiement, aucun mandat accordé, aucun budget approuvé. | V02 §1, p. 3, et toutes les notes |
| **« non vérifié »** | Ce que le volume ne donne pas, ou un renvoi à un autre volume ; jamais une lacune de lecture. | V04 §16, p. 17 |
