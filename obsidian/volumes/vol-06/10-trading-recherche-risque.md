---
volume: 06
section: 10
titre: "Traiter le trading comme une activité de recherche et de risque distincte"
pages_source: "107-108"
pages_internes: "10-11 / 17"
statut: proposition
theme: "recherche quantitative, backtest, simulation et absence de mandat"
---

# §10 — Traiter le trading comme une activité de recherche et de risque distincte

## Ce que dit la section

Le réseau pourrait héberger une branche quantitative, avec agents de données, recherche, simulation, contrôle des risques et exploitation technique. Elle **ne serait pas chargée de combler automatiquement un retard du chiffre d'affaires commercial**. Et surtout : « Le présent programme ne définit aucun ordre réel et n'accorde aucun mandat de négociation. »

Trois stades, dans l'ordre :

1. **Hypothèse précise** : marché, information disponible à l'époque, fréquence, mécanisme supposé et coûts. « Les tests conserveraient l'ensemble des essais effectués. » Sélectionner après coup le meilleur parmi « des milliers de paramètres » produit un risque de surapprentissage ; Bailey et collègues proposent un cadre pour l'évaluer **[4]**.
2. **Évaluation dans le temps**, selon les méthodes du **volume 03** : réglage sur une période, puis gel, puis test sur la suivante, sans observer le futur. Les séries tiennent compte des instruments disparus, des modifications de composition, des corrections et des dates réelles de publication. Un LLM « peut néanmoins contenir dans ses poids des connaissances postérieures : filtrer ses documents ne suffit pas à les supprimer ». Les modèles dont l'historique d'entraînement est inconnu seraient « évalués prospectivement après gel avant toute conclusion forte ».
3. **Simulation d'ordres en temps réel**, avec journal des prix observés, délais, rejets et exécutions supposées. Le paper trading n'est pas une validation complète : la documentation Alpaca mentionne des limites sur l'impact de marché, le glissement lié à la latence et la position dans la file d'ordres **[5]**. « Le moteur de Starnet devrait identifier ses propres hypothèses de remplissage. »

**Exemple fictif** : « un test produit 20 000 USD de gain avant coûts. Après 8 000 USD de frais et spreads, 4 000 USD de glissement simulé et 3 000 USD de données ou financement imputé, le résultat tombe à 5 000 USD. » Le texte précise que ce calcul « ne démontre pas une rentabilité future ».

Un stade d'exécution réelle demanderait **un mandat spécifique** : instruments, capital, exposition, fréquence, perte maximale, règles d'arrêt et responsables. Une fois ce mandat attribué, l'exécution conforme pourrait être automatique. « Aucun agent ne pourrait augmenter son levier ou son budget pour récupérer une perte. » Le drawdown « suiva[rait] la baisse depuis un sommet de valeur » ; les seuils seraient fixés selon la stratégie et le capital, « sans prétendre à une protection garantie ».

La capacité serait évaluée : « une stratégie rentable sur de faibles montants peut se dégrader quand ses ordres déplacent les prix ». Les risques communs entre stratégies, fournisseurs, marchés et contreparties seraient agrégés. « Les volumes échangés ne seraient pas comptés comme ventes » ; résultat réalisé, résultat latent, capital et trésorerie resteraient séparés. Le traitement comptable relève d'un cadre distinct, « notamment IFRS 9 lorsque applicable, à déterminer avec les professionnels compétents » **[3]**.

## Détail page par page

### Page 107 of 114 — page 10 / 17

La page commence par la fin du §9 (contenus, fichiers générés — voir [[09-produits-numeriques-donnees]]), puis contient la majeure partie du §10 : le refus de tout ordre réel et de tout mandat de négociation, les trois stades (hypothèse, évaluation temporelle, simulation), les renvois **[4]** et **[5]**, l'exemple chiffré fictif 20 000 − 8 000 − 4 000 − 3 000 = 5 000 USD, le contenu obligatoire du futur mandat d'exécution, l'interdiction d'augmenter levier ou budget pour récupérer une perte, et la définition du drawdown.

### Page 108 of 114 — page 11 / 17

Fin du §10 : capacité et effet de taille, agrégation des risques communs, volumes échangés non comptés comme ventes, séparation résultat réalisé / latent / capital / trésorerie, renvoi IFRS 9 **[3]**. La page enchaîne sur le §11 (portefeuille de 100 millions USD) — voir [[11-portefeuille-100-millions]].

## Vérification arithmétique du texte

- 20 000 − 8 000 − 4 000 − 3 000 = **5 000 USD** ✔. Le texte qualifie lui-même l'exemple de « fictif » et refuse d'en tirer une rentabilité.

## Ce qui est décidé (au titre de la conception)

- Aucun mandat de négociation n'est accordé dans ce volume.
- Tous les essais sont conservés, pas seulement les meilleurs.
- Un modèle à historique d'entraînement inconnu n'autorise aucune conclusion forte avant une évaluation prospective après gel.
- Aucun agent ne peut augmenter son levier ou son budget pour récupérer une perte.
- Les volumes échangés ne sont pas des ventes.

## Ce qui reste ouvert

- Le mandat d'exécution réelle n'est ni rédigé ni attribué ; ses sept éléments sont seulement listés.
- Les hypothèses de remplissage du moteur restent à établir.
- Aucun seuil de drawdown, aucune perte maximale, aucun capital de trading n'est chiffré.
- La référence au **volume 03** (méthodes d'évaluation temporelle) n'est pas détaillée ici : **non vérifié** dans ce volume.
- Aucun cadre comptable n'est tranché : IFRS 9 « lorsque applicable ».
- Le texte ne dit pas qui contrôle les risques de la branche, ni comment un mandat serait révoqué.

## Engagement créé

- Conserver la trace de tous les essais, y compris négatifs.
- Aucune conclusion forte sur un modèle dont l'historique d'entraînement est inconnu.
- Toute exécution réelle attend un mandat écrit ; sans mandat, la branche reste en simulation.

## Voir aussi

- [[11-portefeuille-100-millions]] — le trading reste hors du calcul commercial
- [[12-consolidation-revenus]] — résultat, trésorerie et revenu ne se confondent pas
- [[13-allocation-capital]] — le risque agrégé et les chocs communs
- [[18-backlog-trajectoire]] — la branche quantitative en simulation comme livrable
