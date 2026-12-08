---
volume: 04
section: 2
section_titre: "Construire un ensemble de modèles spécialisés"
pages_source: [63, 64, 65]
pages_internes: "4-6"
statut: proposition
theme: "architecture de modèles, prévisions, outils, causalité"
---

# 02 — Construire un ensemble de modèles spécialisés

> Pages PDF 63 (fin), 64 et 65 (début). Section annoncée page 4 au sommaire.

## PDF 63 (p. 4/18) — Début de la section 2

**Ce que dit la page** : le noyau est un « graphe de connaissances relié à des documents » ; chaque affirmation porte source, période de validité, date de connaissance et droits ; les contradictions restent consultables et une correction ne supprime pas l'historique d'audit. La recherche combine correspondances exactes, recherche textuelle, similarité sémantique, filtres géographiques et temporels. Le RAG est défini comme la combinaison d'une mémoire paramétrique et d'une mémoire documentaire externe [1]. Les droits du demandeur et la date de référence s'appliquent avant la sélection. Les passages gardent leurs identifiants de preuve.

**Chiffres et noms** : quatre modes de recherche ; référence [1] ; sigle RAG.

**Décidé / proposé** : ordre recherche = droits, date, puis sélection.

**Ouvert** : aucune mesure de qualité de récupération n'est donnée (non vérifié).

**Engagement créé** : « Les contradictions resteraient consultables » ; une correction ne fait pas disparaître l'historique.

## PDF 64 (p. 5/18) — Géo/multimodal, prévisions, outils, causalité

**Ce que dit la page**

- Suite AlphaEarth : la documentation officielle décrit « leur distribution et leur licence » ; ces embeddings « ne sont ni une observation instantanée ni l'identité juridique des entreprises présentes sur un territoire » [11].
- Règle d'adoption : « Un encodeur serait évalué sur les pays et capteurs pertinents avant adoption ». Les composants restent remplaçables ; leurs conditions d'usage sont enregistrées « séparément de celles des données brutes ».
- Prévisions : commencer par des références simples (« dernière valeur, moyenne saisonnière ou régression adaptée »). Un modèle complexe n'est retenu que s'il « améliore une décision et une métrique hors échantillon ».
- Contenu obligatoire de chaque sortie : « variable, horizon, unité, instant d'émission, intervalle et domaine de validité ».
- Les modèles diffèrent par métier : « disponibilité déclarée d'un bateau », « fréquentation d'une zone », « délai d'un fournisseur ». Les intervalles sont évalués « sur des observations ultérieures, par pays, saison et niveau d'activité ».
- Abstention : « Un événement jamais observé ou une rupture structurelle déclencherait une dégradation de confiance ou une abstention ».
- Réseau d'exploitation : STN-VENTURES pourrait demander des modèles financiers ; « Le volume 03 définit les méthodes de backtest et le volume 06 les mandats, le capital et l'exploitation ». Le protocole distingue recherche historique, évaluation successive sur périodes futures, simulation d'ordres et exécution « éventuellement autorisée par un mandat distinct ».
- Labels financiers : « Les coûts, écarts de prix, capacité du marché et pertes cumulées feraient partie des labels et évaluations ». Une régularité historique ne prouve « ni sa persistance ni la possibilité de l'exploiter à grande échelle ». « ATL-ML ne transformerait pas une prévision en autorisation de transaction ».
- Raisonnement assisté par outils : le LLM interprète les demandes, propose des requêtes, explique des résultats ; des outils déterministes vérifient « budgets, unités, contraintes de calendrier et compatibilités » ; les autorisations d'action sont contrôlées « hors du modèle ». Livrable : « une justification concise fondée sur des preuves et calculs, avec hypothèses explicites ».
- Routeur : il sélectionne « le composant le moins coûteux suffisant » parmi requête directe, petit modèle d'extraction, recherche documentaire, modèle spécialisé, modèle généraliste. « Le nombre d'agents permanents ne fixerait pas le nombre d'inférences simultanées ».
- Modèles causaux : ATL-LAB fournit des modèles dont « les variables, hypothèses et validations sont décrites ». ATL-ML peut apprendre un substitut de simulateur, mais le compare « au simulateur et aux observations disponibles » ; les sorties simulées « garderaient leur origine ». Une corrélation aide à formuler une hypothèse ; une conclusion causale demande « un dispositif d'identification adapté ».

**Chiffres et noms** : six champs obligatoires par prévision ; cinq composants possibles pour le routeur ; références croisées aux volumes 03 et 06.

**Décidé / proposé** : prévisions simples d'abord, sortie bornée et datée ; autorisations hors du modèle ; routeur au coût minimal.

**Ouvert** : le mandat de négociation de STN-VENTURES est défini au volume 06, hors de ce volume (non vérifié ici).

**Engagement créé** : pas de prévision transformée en autorisation de transaction ; une simulation garde son origine.

## PDF 65 (p. 6/18) — Fin de la section 2, puis section 3

**Ce que dit la page (partie section 2)** : une simulation ne devient pas fiable « parce que sa narration est convaincante » ; le service indique les changements de régime qu'il ne sait pas représenter et « les paramètres auxquels le résultat est sensible ».

**Chiffres** : aucun chiffre sur cette portion.

**Décidé / proposé** : déclarer les régimes non représentés et les paramètres sensibles.

**Ouvert** : aucun seuil de sensibilité n'est défini (non vérifié).

**Engagement créé** : le service doit exposer ses limites de représentation, pas seulement son résultat.

**À retenir** : prévisions simples d'abord, sorties datées et bornées, causalité seulement par identification, autorisations hors du modèle.
