---
name: ecrire-un-skill
description: Écrire une compétence dans .agents/skills au format que Sextant lit vraiment, et distinguer ce qui est généré par le quart de nuit de ce qui s'écrit à la main. À utiliser pour ajouter, corriger ou faire évoluer un skill, ou quand une compétence n'apparaît pas.
---

# Écrire un skill

## Deux origines, deux gestes

- **Généré** : une intention dans `data/intentions/*.json` (ou
  `.gev/intentions/`) devient un corps de skill par
  `services/starnet/agents/intents.js:intentSkill`, puis un fichier par
  `services/starnet/agents/steward.js:forgeSkill`. Le chiffre cité est relu dans l'état du
  projet à chaque passage.
- **Manuel** : une procédure que le projet ne mesure pas — `community-pr` en est
  l'exemple.

Corriger un skill généré se fait **dans son intention**, jamais dans le
`SKILL.md` : `forgeSkill` n'écrase pas un fichier existant, et éditer le texte
fera diverger la compétence de sa mesure.

## La forme

`.agents/skills/<slug>/SKILL.md`, frontmatter `name` + `description`, slug en
minuscules et tirets, identique au nom du dossier. Corps court : viser moins de
500 lignes, et déporter le détail vers des fichiers voisins plutôt que de le
tasser.

La `description` sert au déclenchement, pas à la documentation : ce que la
compétence fait **et quand** l'utiliser, avec les mots qu'un humain emploierait.
Elle est lue seule, avant tout le reste.

## Ce qui rend un skill utile

- Une section **pièges** qui grandit avec les échecs réels : c'est le contenu au
  plus fort signal.
- Des chemins et des commandes exactes, pas des principes.
- Ne pas énoncer ce que le code dit déjà : n'ajouter que ce qui pousse hors du
  réflexe par défaut.
- Énoncer l'objectif et les contraintes, pas six étapes rigides.

## Vérifier

`services/starnet/agents/trainingSet.js:readSkillFiles` **saute silencieusement** un skill
malformé : rien n'échoue, la compétence disparaît. Après écriture, vérifier que
le fichier est lu, que `name` correspond au dossier, et que
`npm run check:boundaries` reste vert si un fichier du projet a bougé.

## Pièges

- Un frontmatter absent ou un nom avec accent/majuscule fait perdre le skill sans
  message.
- Un skill déguisé en tutoriel général n'est jamais déclenché : il lui manque sa
  condition d'usage.
- Le total `skills` de l'inventaire du quart est mesuré, pas déclaratif : ajouter
  des fichiers change le chiffre, pas la qualité.
- Deux skills qui se recouvrent se déclenchent au hasard : préférer une
  compétence nette par catégorie.

## Où lire

`docs/INTENTIONS.md` (format d'intention et génération),
`services/starnet/agents/steward.js` (`forgeSkill`), `.agents/skills/community-pr/SKILL.md`
(exemple manuel).
