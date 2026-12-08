---
volume: "03"
section: "3 — Choisir la méthode selon la question"
pages_source: "46-47"
statut: proposition
theme: "familles de méthodes, exogénéité, optimisation, simulation"
---

# 3 — Choisir la méthode selon la question

> PDF p. 46-47 · document p. 5-6/18. Statut : proposition.

## Ce que dit la page

« La première décision méthodologique consiste à définir le type de réponse recherché. » Une étude de fréquentation, une estimation d'effet et une allocation de ressources ne sont pas interchangeables. Un tableau à neuf lignes associe chaque famille de méthode à la question traitée et à la limite à déclarer.

## Détail page par page

### p. 46 — Tableau des familles, exogénéité, OR-Tools

- **Idée.** Le choix de méthode se fait par la question, pas par l'outil disponible.
- **Chiffres et identifiants.** Neuf familles dans le tableau ; référence [2] OR-Tools CP-SAT.
- **Tableau des familles (verbatim condensé).**

| Famille | Question traitée | Limite à déclarer |
|---|---|---|
| Observation exogène | Qu'a-t-on constaté sans intervention ATLAS | Couverture et biais de collecte |
| Analyse descriptive | Comment se répartissent les faits observés | Une association ne démontre pas un effet |
| Prévision | Que prévoit-on à une échéance donnée | Validité temporelle et changement de contexte |
| Analyse contrefactuelle | Que changerait une intervention définie | Hypothèses d'identification causale |
| Optimisation | Quel plan satisfait les contraintes choisies | Qualité des données et périmètre du modèle |
| Monte Carlo | Comment varient les sorties avec les hypothèses tirées | Validité des distributions et dépendances |
| Événements discrets | Que produisent files, ressources et calendriers | Mécanismes et durées correctement représentés |
| Modélisation par agents | Que produisent des interactions locales | Comportements supposés et calibration |
| Modèle physique spécialisé | Quelles conséquences suivent des lois modélisées | Résolution, paramètres et validation sectorielle |

- **Définition clé.** « Une observation dite exogène est ici une observation recueillie hors d'une intervention ATLAS. » Cette étiquette « ne suffit pas à établir l'exogénéité statistique requise par une analyse causale ». Exemple : un capteur installé dans les zones les plus fréquentées donne un échantillon sélectionné.
- **Décision / règle.** Pour un planning de bateaux, « un problème de contraintes explicites est souvent approprié ». OR-Tools CP-SAT documente des états distincts : solution optimale, réalisable, infaisable, modèle invalide ou résultat inconnu. ATLAS conserverait ces états ; « une recherche interrompue ne devient pas une preuve d'impossibilité » [2].
- **Ce qui reste ouvert.** Aucun critère chiffré de sélection entre familles ; le choix reste argumenté au cas par cas.
- **Engagement créé.** Déclarer la limite propre à la famille retenue et conserver l'état exact du solveur.

### p. 47 — Simulation à événements discrets, agents, modèle par défaut

- **Idée.** Chaque famille a un usage typique ; l'outil ne valide pas les hypothèses du cas.
- **Événements discrets.** Pour une file d'attente au quai ou une équipe de maintenance partagée, la simulation à événements discrets représente arrivées, ressources occupées et fins d'opérations. SimPy fournit processus et ressources partagées ; « cela ne valide pas les durées utilisées dans une étude particulière » [3].
- **Agents.** Un modèle par agents devient utile quand la question porte sur l'interaction de comportements, par exemple l'adoption d'une infrastructure par plusieurs exploitants. Mesa fournit des composants pour ces modèles et leur analyse. « Les agents simulés représentent des acteurs hypothétiques ; ils ne sont pas les agents permanents de Starnet » [4].
- **Défaut méthodologique.** « Le choix par défaut serait le modèle le plus simple qui représente les mécanismes nécessaires et peut être confronté à des observations. »
- **Rôle du modèle de langage.** Il aide à formuler des hypothèses, écrire du code et expliquer les résultats. « Il n'est pas utilisé comme oracle attribuant des probabilités de réussite à partir d'une description narrative. »
- **Chiffres.** Aucun, hors numéros de référence.
- **Ce qui reste ouvert.** Le texte ne donne pas de test de suffisance pour décider qu'un modèle est « le plus simple ».
- **Engagement créé.** Justifier la famille et le niveau de complexité ; ne pas présenter un LLM comme estimateur de probabilité de réussite.

## Ce qui reste ouvert

- Critères de passage d'une famille à une autre (p. 46-47).
- Validation des durées et des comportements simulés (p. 47).
- Seuil de preuve exigé pour qualifier une observation d'exogène (p. 46).

## Engagements créés

- Associer chaque étude à une famille et à sa limite déclarée (p. 46).
- Conserver les états de solveur, y compris « inconnu » (p. 46).
- Ne pas traiter un modèle comme preuve de faisabilité ou de réussite (p. 46-47).
