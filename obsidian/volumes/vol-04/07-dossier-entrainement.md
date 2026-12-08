---
volume: 04
section: 7
section_titre: "Produire un dossier d'entraînement supervisé"
pages_source: [68, 69]
pages_internes: "9-10"
statut: proposition
theme: "dossier d'entraînement, traçabilité ER, exemple synthétique"
---

# 07 — Produire un dossier d'entraînement supervisé

> Pages PDF 68 (fin) et 69 (début). Section annoncée page 9 au sommaire.

## PDF 68 (p. 9/18) — Point de départ, contenu du dossier, début de l'exemple

**Ce que dit la page**

- Chaque campagne part « d'un ResearchBrief du laboratoire ou d'une demande produit documentée ». Exemple cité : « réduire les réponses qui confondent une disponibilité déclarée avec une réservation confirmée, à date constante ».
- La campagne définit « le défaut, sa fréquence mesurée, les cas exclus, la cible et la condition d'arrêt ».
- Le dossier contient « une DV figée, les instructions d'annotation, les accords entre annotateurs, un jeu de développement, un test indépendant et un ensemble de rétention ». Le modèle de base est « référencé par empreinte ».
- L'**ExperimentRun ER** enregistre « code, environnement, hyperparamètres, graines, matériel, durées, consommation et résultats ». Un manifeste doit permettre de reproduire la préparation ; DVC fournit des mécanismes de dépendances, versions et reproduction de pipelines pouvant soutenir cette fonction [5].
- L'adaptation supervisée vise « les réponses et appels d'outils attendus ». Les « champs internes de traçabilité ne seraient pas tous présentés au modèle ». Le « masque de perte » exclut les éléments qui ne doivent pas être appris comme sortie.
- TRL documente l'entraînement sur les réponses de l'assistant ; « la compatibilité du format de conversation et du gabarit doit être vérifiée » [3].
- Avertissement : « Exemple de dossier entièrement fictif ». Entités, preuves et horaires « sont inventés » ; l'exemple appartient « au corpus synthétique en quarantaine, et non à une observation du monde ».
- Début du JSON : `sample_id` « SYN-TEMP-0007 », `dataset_id` « DV-DEMO-TEMP-01 », `origin` « synthetic_fixture », `status` « quarantine », `task` « availability_as_of », `as_of` « 2026-11-20T10:00:00Z », `question` « Le bateau DEMO-A est-il réservé le 29 novembre ? ».

**Chiffres, noms, définitions** : cinq éléments définis par campagne ; six pièces du dossier ; neuf champs enregistrés dans l'ER ; références [5] DVC et [3] TRL.

**Décidé / proposé** : dossier figé, modèle de base par empreinte, manifeste reproductible.

**Ouvert** : le ResearchBrief n'existe pas encore (non vérifié) ; aucun accord entre annotateurs n'est mesuré à ce stade.

**Engagement créé** : la compatibilité du format de conversation et du gabarit doit être vérifiée avant entraînement.

## PDF 69 (p. 10/18) — Fin du JSON, motifs de rejet, puis section 8

**Ce que dit la page**

- Suite du JSON : `evidence` avec `id` « DEMO-E1 », `known_at` « 2026-11-20T09:00:00Z », `valid_time` « 2026-11-29T14:00:00Z », `statement` « Disponibilité déclarée, sans réservation confirmée. »
- `target` : deux `answer_lines` — « Au 20 novembre à 10 h UTC, aucune réservation n'est confirmée. » et « Le créneau est uniquement déclaré disponible. » — `evidence_ids` [« DEMO-E1 »], `status` « declared_available », `missing` [« confirmation fournisseur pour tout engagement »].
- Champs de contrôle : `excluded_later_evidence` « DEMO-E2 connu le 21 novembre », `rights_review` « required_before_training », `reviewers` [« pending », « pending »].
- Lecture de l'exemple : une réservation connue le lendemain « pourrait servir à une autre tâche, mais pas à la réponse historique ci-dessus » ; l'exemple enseigne « un comportement de lecture des preuves, pas la mémorisation d'une disponibilité » ; les identifiants fictifs « ne seraient pas exposés comme des sources réelles ».
- Motifs de rejet du dossier : cible qui utilise une preuve postérieure ; droits d'entraînement absents ; données privées d'un autre client ; même entité qui contamine le test ; déclaration devenue fait confirmé ; annotation qui exige « une causalité non démontrée » ; sortie qui cite « une pièce qui ne soutient pas l'affirmation ».
- Garde-fous : « Un score automatique favorable ne suffirait pas à promouvoir l'exemple » ; « Deux évaluateurs pourraient contrôler les cas sensibles, avec arbitrage des désaccords » ; l'échantillon de test serait « tenu hors des outils d'annotation générative et des prompts d'entraînement » ; les exemples synthétiques acceptés « resteraient identifiés » pour mesurer leur effet séparément.

**Chiffres, noms, définitions** : sept motifs de rejet ; deux évaluateurs ; deux `reviewers` « pending ».

**Décidé / proposé** : sept causes de rejet opposables ; double lecture des cas sensibles.

**Ouvert** : les reviewers sont « pending » ; aucune campagne réelle n'est décrite (non vérifié).

**Engagement créé** : une déclaration ne devient jamais un fait confirmé dans une cible d'entraînement.

**À retenir** : dossier figé et reproductible, ER tracé, exemple synthétique en quarantaine, sept motifs de rejet.
