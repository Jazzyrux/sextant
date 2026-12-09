# La couche de profondeur du coffre

Ce document est la procédure qu'un chat d'étude de volume suit pour détailler l'étude au
maximum. Il ne remplace pas `docs/MCP-COFFRE.md` : celui-ci explique comment lire le coffre,
celui-ci explique comment écrire une note qui va plus loin que la note de volume, sans jamais
inventer ni conclure au-delà de la page.

Une note de profondeur approfondit **une** note de volume existante. Elle ne la réécrit pas,
ne la remplace pas et ne touche jamais `obsidian/volumes/`. Elle vit sous
`obsidian/apprentissages/` et se vérifie par une commande.

## 1. Ce que la note de volume version 1 contient déjà

La version 1 est le standard actuel des 112 notes de volume, par exemple
`obsidian/volumes/vol-01/01-la-frontiere-concurrentielle.md` :

- l'**idée** de la section en une ou deux phrases ;
- les **chiffres et les noms** de la page, avec les dates ;
- les **définitions** que la page pose ;
- ce qui est **décidé**, ce qui est seulement **proposé** ;
- les **points ouverts** ;
- les **engagements** que la section crée pour la suite ;
- le détail **page par page**.

La version 2 garde tout cela et ajoute quatre couches. Une note de profondeur qui perd un
élément de la version 1 est incomplète, même si elle est plus longue.

## 2. Structure de note version 2

Douze sections, dans cet ordre, avec ces titres exacts (le vérificateur les cherche mot pour
mot) :

1. **Idée** — la thèse de la page en une phrase, reformulée sans citation.
2. **Chiffres** — chaque nombre, chaque date, avec sa page. Un chiffre absent s'écrit « aucun
   chiffre donné » : on n'en fabrique pas.
3. **Définitions** — les termes que la page fixe, et le renvoi au glossaire [[GLOSSAIRE]].
4. **Décisions** — ce qui est tranché, par qui, à quelle page. Une proposition n'est pas une
   décision.
5. **Points ouverts** — ce que la page laisse en suspens, y compris ce qu'elle promet de
   traiter plus loin et ne traite pas.
6. **Engagements** — ce que la section oblige à faire ensuite, formulé comme un test
   vérifiable.
7. **Page par page** — une entrée par page de la plage : numéro, contenu, marqueur de
   pagination du dossier.
8. **Citations exactes** — le texte de la page, entre guillemets, suivi de sa page. Voir §3.
9. **Ce que la page affirme sans le prouver** — chaque affirmation non étayée, nommée, avec
   la raison de son statut.
10. **Tensions** — une contradiction ou une gêne avec une autre page, du même volume ou d'un
    autre volume, avec les deux citations et les deux pages. Voir §4.
11. **Conséquences produit et exploitation** — ce que la page change concrètement pour le
    produit (écrans, contrats, données) et pour l'exploitation (run, coût, incident, support).
    Une conséquence sans effet observable n'est pas une conséquence : c'est un commentaire.
12. **Questions à trancher par Jules Riva** — des questions fermées, numérotées, chacune
    avec la page qui les provoque. Pas de recommandation déguisée en question.

L'en-tête YAML porte au minimum : `type: note_de_profondeur`, `note_source` (wikilien de la
note de volume), `volume`, `section`, `pages_source`, `statut`, `dossier` (chemin du texte du
dossier), `procedure: docs/COFFRE-PROFONDEUR.md`, `date_redaction`.

Modèle complet et vérifié : `obsidian/apprentissages/modele-profondeur.md`.

## 3. Règle de citation

Une citation se compose de trois choses, et de rien d'autre :

> le texte exact, entre guillemets « », suivi de sa page entre parenthèses.

- Le texte est copié du dossier `docs/ATLAS-STARNET-DOSSIER.txt`, à la lettre : mêmes mots,
  même ordre, même ponctuation, même apostrophe.
- Une citation est attribuée à la page du dossier, pas à la note de volume qui la reprend.
  Deux paginations existent : la page interne du volume, et la page du PDF. On cite la page
  interne, comme les notes de volume.
- On ne cite pas une phrase incomplète. Si le début de la phrase ne sert pas, on coupe avec
  des points de suspension **entre crochets** `[…]` et on le signale.
- On ne fusionne pas deux phrases en une citation. Deux phrases, deux citations.
- Une citation sans page se supprime. Une page sans citation se décrit, elle ne s'invente pas.
- Une citation ne sert pas d'argument : elle sert de preuve. Le commentaire vient après, dans
  une section distincte.

Le contrôle automatique exige au moins trois citations au format `« … » (p. N)`.

## 4. Liens croisés obligatoires entre volumes

Une note de profondeur ne se lit pas seule.

- **Deux volumes au minimum**, en wikilien de chemin complet :
  `[[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]]`. Les six volumes ont des fichiers
  homonymes : le chemin complet est obligatoire.
- Le lien porte une **raison** : « même décision », « chiffre contradictoire », « dépendance
  d'exécution ». Un lien sans raison est un ornement.
- Chaque **tension** (§10 de la note) cite les deux pages, celle du volume étudié et celle de
  l'autre volume.
- Une **question à trancher** qui concerne deux volumes cite les deux.
- Un terme nouveau est ajouté au glossaire commun dans la même passe.

## 5. Glossaire commun

Le glossaire est `obsidian/GLOSSAIRE.md`, un seul fichier pour les six volumes. Sa règle de
tenue est écrite dedans, en tête, et se résume ainsi :

1. un terme, une entrée, avec sa page ;
2. une définition sans page se supprime ;
3. une divergence entre deux pages se garde, datée et nommée, elle ne s'efface pas ;
4. le glossaire enregistre l'usage, il ne décide pas — une décision passe par
   `coffre_apprendre` avec le type `decision` ;
5. aucune note de profondeur n'est valide sans le lien [[GLOSSAIRE]].

## 6. Ce qu'une note de profondeur n'a pas le droit de faire

- **Inventer un chiffre.** Ni ordre de grandeur, ni fourchette, ni « environ ». Un chiffre
  absent se déclare absent.
- **Paraphraser une citation** en la présentant comme une citation. Si le texte est cité, il
  est exact. Sinon, il est commenté, sans guillemets.
- **Conclure au-delà de la page.** Une page qui propose ne prouve pas. Une page qui décrit un
  mécanisme ne démontre pas son efficacité. La note dit ce que la page dit, puis ce qu'elle ne
  dit pas.
- **Attribuer à Jules Riva une décision qu'il n'a pas prise.** Ses décisions ouvertes
  s'écrivent comme des questions.
- **Écrire dans `obsidian/volumes/`**, dans un `RUNLOG`, dans `INDEX.md`, dans
  `TACHES-GLOBALES.md` ou dans `CONTEXTE.md`. Ces fichiers sont en lecture seule.
- **Citer une source non lue.** Une référence du dossier n'est pas une source vérifiée : elle
  se cite comme référence du dossier, avec sa page, et reste `fait_non_verifie`.
- **Compter une couverture de scénarios comme une probabilité**, ou une performance simulée
  comme un revenu encaissé. Ce sont les pièges déjà écrits dans `obsidian/CONTEXTE.md` §5.

## 7. Écrire l'apprentissage qui va avec

Une note de profondeur produit au moins une entrée d'apprentissage, avec `coffre_apprendre` :
la décision, la bonne pratique, le piège ou le fait vérifié que l'étude a établi, avec sa
source (note et page) et sa session. C'est la règle de session du dépôt, écrite dans
`AGENTS.md`.

Types acceptés : `decision`, `best_practice`, `piege`, `fait_verifie`, `fait_non_verifie`.
Un type inconnu est refusé. Une entrée vide est refusée. Une entrée n'écrase jamais une autre :
un second appel crée un second fichier.

## 8. La commande exacte

Un chat d'étude de volume lance, depuis la racine du dépôt, après avoir écrit sa note :

```sh
node mcp/sextant-3d/profondeur.mjs obsidian/apprentissages/<note>.md
```

Sortie `0` : la note a ses douze sections dans l'ordre, au moins trois citations avec page, au
moins deux volumes liés et le lien vers le glossaire. Sortie `1` : le JSON nomme chaque
manque. Sortie `2` : la commande a été mal appelée.

Puis l'index et les tests :

```sh
node mcp/sextant-3d/apprentissages-index.mjs && node --test mcp/sextant-3d/*.test.mjs
```

## 9. Ce que la commande ne vérifie pas

Le vérificateur contrôle la forme, pas le fond. Il ne peut pas décider si une citation est
exacte, si un chiffre est inventé ou si une conclusion dépasse la page. Ces trois points se
relisent à la main, dossier ouvert, page ouverte. Une note qui passe la commande et contredit
la page reste fausse : la commande est un garde-fou, pas une preuve.
