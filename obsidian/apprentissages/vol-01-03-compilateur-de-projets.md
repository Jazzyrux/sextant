---
type: note_de_profondeur
note_source: "[[volumes/vol-01/03-un-compilateur-de-projets]]"
volume: 01
section: 3
pages_source: "3-4"
statut: proposition
dossier: "docs/ATLAS-STARNET-DOSSIER.txt"
procedure: "docs/COFFRE-PROFONDEUR.md"
date_redaction: "2026-12-09"
---

# Profondeur — V01 §3, « Un compilateur de projets » (p. 3-4)

Cette note approfondit [[volumes/vol-01/03-un-compilateur-de-projets|V01 §3]] sans la
remplacer. La section commence au bas de la page 3 et se termine au haut de la page 4 ; le
reste de ces deux pages appartient aux sections 2 et 4. Texte cité :
`docs/ATLAS-STARNET-DOSSIER.txt`, pages 3 et 4.

## 1. Idée

Le compilateur est le passage d'une demande écrite à un programme d'opérations réelles, avec
sept éléments par programme et un partage strict des rôles : le modèle de langage interprète
et propose, un moteur de contraintes contrôle ce qui est formalisé, des opérateurs habilités
confirment ce qui ne peut pas l'être. La page pose aussi une limite de vérité : un programme
calculé n'est pas une preuve de conformité ni de fiabilité physique.

## 2. Chiffres

- **40 personnes** : taille de l'exemple fictif de prestation nautique (p. 3).
- **Deux heures** : durée de la prestation dans le tableau du programme (p. 3).
- **Sept éléments** de programme : résultat, contraintes fermes, préférences, dépendances,
  engagement, repli, vérification (p. 3-4). Ce compte est celui des lignes du tableau : trois
  p. 3, quatre p. 4.
- **Trois offres** dans l'exemple de message d'échec, « les trois offres reçues » (p. 4). C'est
  un nombre de rédaction, pas un paramètre.
- **Six attributs** par opération : entrées, conditions préalables, ressources, responsable,
  fenêtre temporelle, résultat attendu (p. 3).
- Aucun prix, aucun délai, aucun budget chiffré, aucune date p. 3-4.

## 3. Définitions

- **Programme d'opérations réelles** : ce en quoi une demande est transformée (p. 3). Il est
  composé d'opérations, chacune portant six attributs (p. 3).
- **Composition** : l'opération de calcul qui établit les dépendances entre opérations (p. 3).
- **Moteur de contraintes** : le composant qui contrôle budgets, quantités, horaires,
  distances et incompatibilités **formalisées** (p. 3). Le mot compte : ce qui n'est pas
  formalisé n'est pas contrôlé.
- **Opérateur habilité** : la personne qui confirme les informations métier non établissables
  automatiquement (p. 3). La page ne nomme ni son mandat ni son employeur.
- **Deux classes d'échec** : la limite de recherche (« aucun plan trouvé ») et
  l'incompatibilité dans un périmètre connu (p. 4). La page exige de ne pas les confondre.
- Renvoi au glossaire commun : [[GLOSSAIRE]] (entrées « Mission complète », « Mandat »).

## 4. Décisions

Aucune décision n'est attribuée à Jules Riva p. 3-4. Trois orientations de conception sont
posées :

1. **Trois rôles séparés** — interprétation par le modèle de langage, contrôle par les règles,
   confirmation par les opérateurs habilités (p. 3). C'est une séparation de responsabilité,
   pas un choix de fournisseur.
2. **Deux messages d'échec distincts**, qui ne doivent pas être confondus (p. 4).
3. **Vérification locale** aux contraintes effectivement modélisées (p. 4).

Le choix du moteur de contraintes, du modèle de langage, du format de programme et du mode de
persistance n'est pas tranché.

## 5. Points ouverts

- **Liste des contraintes formalisables** : absente. La page nomme cinq familles — budgets,
  quantités, horaires, distances, incompatibilités — sans dire lesquelles sont dans le
  premier périmètre (p. 3). Non vérifié.
- **Identité de l'opérateur habilité** : non définie (p. 3). Aucun lien avec un mandat écrit
  n'est fait dans cette section, alors que le volume 05 (p. 83) fait du mandat la condition
  d'une action.
- **Format d'échange** entre les trois composants : non spécifié (p. 3-4).
- **Arbitrage d'un désaccord** entre le moteur et l'opérateur : non traité (p. 3).
- **Traçabilité du jeu de contraintes** : la page exige d'expliquer l'échec (p. 4) mais ne dit
  pas qu'il faut conserver la version des contraintes utilisées. Sans elle, l'explication n'est
  pas rejouable.
- **Portée de « locale »** : la page ne dit pas ce qui se passe quand la contrainte manquante
  est hors du modèle (p. 4).

## 6. Engagements

- **Test 1** : tout plan refusé nomme soit une limite de recherche, soit une incompatibilité
  précise, dans deux messages distincts (p. 4). Un message générique ne satisfait pas la page.
- **Test 2** : tout programme produit affiche ses sept éléments, y compris le repli et la
  vérification (p. 3-4). Un programme sans repli n'est pas complet.
- **Test 3** : aucune sortie du modèle de langage ne peut engager une ressource ou créer une
  permission ; seuls les opérateurs habilités confirment (p. 3).
- **Test 4** : la note de vérification dit sur quel jeu de contraintes elle porte (p. 4). Une
  vérification sans périmètre écrit ne prouve rien.

## 7. Page par page

- **Page 3** — fin de la section 2 (carte, coût du changement, score opaque, recherche depuis
  les ressources) puis la section 3 : transformation de la demande en programme, six attributs
  par opération, composition des dépendances, exemple fictif de 40 personnes, trois rôles,
  et les trois premières lignes du tableau (résultat, contraintes fermes, préférences).
  Marqueur de pagination : « 3 / 19 ».
- **Page 4** — les quatre dernières lignes du tableau (dépendances, engagement, repli,
  vérification), l'exigence d'expliquer l'échec avec deux messages distincts, la vérification
  locale aux contraintes modélisées, puis le début de la section 4 (engagements conditionnels,
  marina, exploitants, installateur). Marqueur de pagination : « 4 / 19 ».
- **Page 2** — section précédente : elle fixe le critère de la mission complète (p. 2), que le
  compilateur ne mesure pas directement.

## 8. Citations exactes

- « ATLAS transformerait une demande en un programme d'opérations réelles. » (p. 3)
- « Chaque opération aurait des entrées, des conditions préalables, des ressources, un responsable, une fenêtre temporelle et un résultat attendu. » (p. 3)
- « Un moteur de contraintes contrôlerait les budgets, quantités, horaires, distances et incompatibilités formalisées. » (p. 3)
- « Les opérateurs habilités confirmeraient les informations métier qui ne peuvent pas être établies automatiquement. » (p. 3)
- « Le compilateur devrait expliquer pourquoi un plan échoue. » (p. 4)
- « La vérification resterait locale aux contraintes effectivement modélisées. » (p. 4)
- « Une représentation informatique ne prouve pas à elle seule la conformité d'une opération ni la fiabilité d'une ressource physique. » (p. 4)
- « Additionner des capacités affichées sur des sites ne suffit pas à établir cette faisabilité. » (p. 3)

## 9. Ce que la page affirme sans le prouver

- **Un programme calculé est exécutable.** La page décrit une composition d'opérations et de
  dépendances, puis reconnaît que la vérification est locale (p. 3-4). Elle ne donne ni
  exemple de programme exécuté, ni taux de réussite.
- **Le moteur de contraintes sait formaliser les incompatibilités métier.** Aucune liste, aucun
  exemple de contrainte formalisée n'est fourni (p. 3). Le mot « formalisées » limite la
  promesse sans dire où est la limite.
- **Le diagnostic d'échec est possible.** La page oppose deux messages (p. 4) sans décrire le
  mécanisme qui distingue une limite de recherche d'une incompatibilité prouvée. Un système
  peut toujours écrire le premier message.
- **Les opérateurs habilités sont disponibles.** Aucun rôle, aucun délai de réponse, aucun
  coût de confirmation n'est donné (p. 3). Or chaque confirmation est du travail humain, que
  la page 15 chiffre à 10 AUD pour 10 minutes dans son exemple.
- **Le programme reste valable après confirmation.** La page ne traite pas la péremption d'une
  confirmation entre l'engagement et l'exécution (p. 3-4) ; la section 4 (p. 4-5) la traite,
  pas cette section.

## 10. Tensions

- **Interne, p. 3 contre p. 4 — programme réel ou représentation.** La page 3 annonce que la
  demande devient « un programme d'opérations réelles » (p. 3) ; la page 4 conclut qu'« Une
  représentation informatique ne prouve pas à elle seule la conformité d'une opération ni la
  fiabilité d'une ressource physique. » (p. 4). Les deux phrases sont compatibles, mais elles
  laissent le produit sans état intermédiaire : rien ne dit quand un programme cesse d'être
  une représentation et devient engageable. C'est le critère manquant de la section.
- **Interne, p. 4 contre p. 17 — vérification locale ou démonstration décisive.** La page 4
  borne la vérification : « La vérification resterait locale aux contraintes effectivement modélisées. » (p. 4).
  La page 17 demande davantage : « La démonstration décisive serait un projet rendu réalisable grâce à la coordination du système, puis exécuté avec des engagements et des résultats vérifiables. » (p. 17).
  Un résultat vérifiable dépend donc de contraintes qui dépassent le modèle local. La page 17
  demande plus que ce que la page 4 promet.
- **Externe, p. 3 contre [[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]] — le moteur
  décrit et le moteur installé.** La page 3 décrit trois composants et leur séparation (p. 3).
  Le volume 02 écrit : « Le noyau initial peut utiliser OpenClaw comme candidat d'orchestration,
  sous réserve d'un audit de l'installation réelle. » (V02 p. 3), après avoir constaté
  qu'« Aucune spécification technique existante de Starnet n'a été retrouvée » (V02 p. 3). La
  section 3 suppose donc un moteur durable dont le socle d'exécution n'est ni inventorié ni
  choisi. Dépendance d'exécution non résolue.

## 11. Conséquences produit et exploitation

- **Produit — écran de mission** : le programme s'affiche en sept blocs, dont le repli et la
  vérification. Un bloc vide est visible comme vide, pas masqué.
- **Produit — messages d'échec** : deux codes distincts, « limite de recherche » et
  « incompatibilité », avec la contrainte nommée dans le second cas. Un message unique rend la
  page 4 fausse et empêche de mesurer la couverture du moteur.
- **Produit — confirmation** : chaque confirmation porte l'identité de l'opérateur, son mandat
  et l'horodatage. La sortie du modèle de langage n'écrit jamais une permission.
- **Données** : chaque plan conserve la version du jeu de contraintes et la version du modèle
  qui l'ont produit. Sans ces deux versions, un échec ne se rejoue pas et le diagnostic n'est
  pas auditable.
- **Exploitation — coût** : les confirmations humaines sont comptées en minutes par mission,
  comme le fait la page 15 (10 minutes, 10 AUD dans son exemple). Une confirmation non comptée
  fausse la contribution.
- **Exploitation — incident** : un plan dont une contrainte est hors modèle passe en revue
  humaine, il ne s'exécute pas par défaut. C'est la conséquence directe de la limite de la
  page 4.
- **Exploitation — mesure** : le taux de plans refusés par classe est un indicateur de
  couverture du moteur ; il se calcule seulement si les deux classes sont séparées.

## 12. Questions à trancher par Jules Riva

1. Quelles contraintes sont formalisées dans le premier périmètre, et lesquelles restent
   confirmées par un opérateur (p. 3) ?
2. Qui est « l'opérateur habilité », sous quel mandat écrit, et qui paie sa confirmation
   (p. 3 ; [[volumes/vol-05/04-agents-permanents-mandats|V05 §4, p. 83]]) ?
3. Quand le moteur et l'opérateur sont en désaccord, lequel des deux bloque le plan (p. 3) ?
4. Un plan refusé arrête-t-il la mission, ou déclenche-t-il le repli prévu au programme
   (p. 4) ?
5. Les deux messages d'échec sont-ils visibles par le client ou internes à l'exploitation
   (p. 4) ?
6. Le jeu de contraintes est-il versionné et conservé avec chaque plan, pour rejouer un refus
   (p. 4) ?

## Renvois

- Note de volume : [[volumes/vol-01/03-un-compilateur-de-projets|V01 §3]].
- Section précédente, même page : [[volumes/vol-01/02-la-carte-des-possibilites|V01 §2]].
- Engagements conditionnels, suite directe : [[volumes/vol-01/04-les-engagements-conditionnels|V01 §4]].
- Socle d'exécution non inventorié : [[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]].
- Mandat d'un opérateur : [[volumes/vol-05/04-agents-permanents-mandats|V05 §4, p. 83]].
- Coût d'une confirmation humaine : [[volumes/vol-01/16-une-economie-par-mission|V01 §16, p. 15]].
- Termes : [[GLOSSAIRE]].
- Procédure et interdictions : `docs/COFFRE-PROFONDEUR.md`.
- Contrôle de cette note : `node mcp/sextant-3d/profondeur.mjs obsidian/apprentissages/vol-01-03-compilateur-de-projets.md`.
