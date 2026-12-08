---
volume: 02
section: 1
titre: "Mandat et décisions de conception"
pages_source: [1, 2, 3]
pages_pdf: "20, 21, 22"
statut: proposition
theme: "Mandat du volume, statut du document, six décisions structurantes"
---

# 1 — Mandat et décisions de conception

Pages 1 à 3. Les pages 1 et 2 sont des pages de service (couverture et sommaire) ; le contenu de section commence p3.

## Page 1 (PDF 20) — page de garde

**Idée.** Page de service. Elle nomme le volume, son objet et son statut, et désarme d'avance toute lecture comme un compte rendu de déploiement.

**Chiffres et noms.** « ATLAS / STARNET - VOLUME 02 » ; titre « Conception équipes permanentes et déploiement mondial » ; sous-titre « Feuille de route opérationnelle » ; « Dossier préparé pour Jules Riva » ; date « 25 novembre 2026 ».

**Définitions.** Aucune. La page pose un statut : « Proposition de conception et de progression. Les identifiants, équipes, budgets et interfaces décrits restent à raccorder à l'environnement réel. » Et : « Ce document ne constate aucun déploiement réalisé. »

**Décidé.** Le volume est une proposition, pas un constat. Aucun élément cité (identifiants, équipes, budgets, interfaces) n'est réputé exister.

**Ouvert.** Rien à raccorder n'est encore raccordé : c'est l'objet des sections suivantes et de l'audit demandé p21.

**Engagement.** Toute affirmation de ce volume doit être lue comme une convention proposée. Une preuve externe est nécessaire avant de présenter un élément comme installé.

## Page 2 (PDF 21) — sommaire

**Idée.** Page de service. Elle donne le plan en quatorze rubriques plus les sources primaires, avec la page interne de chaque rubrique.

**Chiffres et noms.** Rubriques et pages : 1 Mandat et décisions de conception → 3 ; 2 Organisation et responsabilités permanentes → 4 ; 3 Le cockpit propriétaire des couches → 8 ; 4 Portefeuille de seize familles de couches → 9 ; 5 Équipes pays et expansion contrôlée → 10 ; 6 Découverte proactive des sources et MCP → 12 ; 7 Chaîne de données et qualité → 14 ; 8 Équipes de développement et modes de livraison → 15 ; 9 Infrastructure et déploiement → 16 ; 10 Exploitation et procédures d'incident → 17 ; 11 Coûts capacité et métriques → 18 ; 12 Backlog et jalons conditionnels → 19 ; 13 Fiches et manifeste opérationnels → 20 ; 14 Interfaces et décisions restantes → 21 ; Sources primaires → 21.

**Définitions.** Aucune. La page précise que « les rubriques et les signets du PDF permettent de naviguer dans le volume ».

**Décidé.** Le découpage en quatorze rubriques est arrêté. Les numéros de page du sommaire sont ceux du volume interne, pas ceux du PDF complet.

**Ouvert.** Non vérifié : la mise en page exacte du sommaire dans le PDF. Dans le texte extrait, les numéros de page précèdent les titres de rubrique ; cette inversion est traitée comme un artefact d'extraction, et non comme une intention de l'auteur.

**Engagement.** Les notes de ce dossier suivent l'ordre du sommaire. Les renvois « p N » utilisent la pagination interne.

## Page 3 (PDF 22) — statut, décision centrale, section 1

**Idée.** La page fixe le statut du document, énonce la décision centrale du programme, définit ce qu'est un agent permanent et liste les six décisions qui structurent tout le volume.

**Chiffres et noms.** Six volumes : 01 vision existante, 02 organisation, 03 laboratoire, 04 intelligence et ML, 05 intégration et commercialisation de l'outil, 06 réseau indépendant d'exploitation. Six décisions. Un candidat d'orchestration : OpenClaw, avec la référence [4]. Une hypothèse de terrain : « L'Australie et les activités nautiques ».

**Définitions.**
- Statut : « Proposition opérationnelle à raccorder à Starnet. » Le document « ne décrit ni une infrastructure déjà installée ni des agents déjà actifs ». « Aucune spécification technique existante de Starnet n'a été retrouvée » ; les identifiants et interfaces sont donc « des conventions proposées ».
- Agent permanent : « une identité durable, un mandat versionné, une mémoire propre, des sessions attribuables et des accès contrôlés ». Il « se réveille sur événement, à échéance ou sur mission » et « ne nécessite pas une inférence permanente ».
- Travailleurs temporaires : ils « exécutent ses sous-tâches et lui rendent un résultat ; ils ne deviennent pas, par leur seule création, de nouveaux responsables permanents ».

**Décidé.** Le périmètre du volume couvre le cockpit, les équipes d'agents, la découverte de sources et de MCP, les couches géographiques, l'ingénierie et l'exploitation. La décision centrale : « Construire un cockpit qui dirige un portefeuille de couches fiables, soutenu par des agents permanents spécialisés, des équipes pays et une chaîne de qualification des sources. » La croissance doit augmenter « les missions réalisables et la qualité des décisions, plutôt que le seul nombre de connecteurs ». Les six décisions sont énoncées :
1. le cockpit possède la vision produit et le contrat de chaque couche ;
2. la découverte reste distincte de la mise en production ;
3. données, permissions, engagements et preuves d'exécution restent des objets différents ;
4. l'organisation conserve une responsabilité humaine pour les décisions engageantes ;
5. les versions des composants et des données permettent de reproduire un résultat ;
6. un pays supplémentaire doit justifier son coût marginal et sa qualité effective.

**Ouvert.**
- OpenClaw n'est qu'un « candidat d'orchestration, sous réserve d'un audit de l'installation réelle ». La documentation officielle décrit des agents avec espaces de travail, répertoires d'état et sessions propres, routage des messages par liaisons. Elle précise aussi que certains stockages de plugins ne deviennent pas automatiquement séparés quand un agent est ajouté. Conclusion de la page : cette capacité « ne prouve pas l'isolation d'une instance Starnet inconnue ».
- Le pays et le domaine du premier pilote ne sont pas décidés : l'Australie et les activités nautiques sont « une hypothèse de terrain initial adaptée à l'expérience de Jules ». Le choix dépendra « de l'accès aux données, d'entretiens avec les opérateurs et d'une mission réellement achetée ou utilisée ».

**Engagement.** Le programme doit produire une chaîne complète avant toute généralisation : « une demande utilisateur précise, une couche utile, des données sourcées, une mission mesurable et un retour d'expérience ». Toute décision d'infrastructure reste suspendue à l'audit de l'installation réelle.

## Ce que la section laisse à faire

- Auditer l'installation Starnet et OpenClaw avant de retenir un orchestrateur (p3).
- Retenir une mission et un pays pilotes par la preuve, pas par préférence (p3).
- Tenir un registre des six décisions et de leurs conséquences (p3).
