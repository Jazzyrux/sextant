---
volume: 02
section: 3
titre: "Le cockpit propriétaire des couches"
pages_source: [8, 9]
pages_pdf: "27, 28"
statut: proposition
theme: "Espaces de travail, contrat de couche, évolution, publication, compatibilité"
---

# 3 — Le cockpit propriétaire des couches

Pages 8 (à partir du titre « 3 Le cockpit propriétaire des couches ») et 9 (premier paragraphe).

## Page 8 (PDF 27) — quatre espaces, contrat de couche, évolution, compatibilité

**Idée.** Le cockpit est le propriétaire du produit : il tient quatre espaces de travail et le contrat de chaque couche. La page définit ce contrat, la procédure d'évolution et les contrôles de compatibilité.

**Chiffres et noms.** Quatre espaces de travail : « la carte des observations, le portefeuille des capacités actionnables, l'atelier des projets et le suivi des engagements ». Une LS (LayerSpec). Cinq rôles consultés sur une évolution : ATL-COCKPIT-LAYERS, ATL-DATA, ATL-TRUST, ATL-DEV, ATL-FINOPS. Quatre issues possibles : expérimentation, réalisation, report, retrait. Quatre temps d'une LS : observation, validité, connaissance par ATLAS, publication.

**Définitions.**
- Espaces : « La même entité peut apparaître dans plusieurs espaces, avec des droits et temporalités différents. Une offre disponible hier ne doit pas devenir une réservation possible aujourd'hui par simple réutilisation de sa fiche. »
- LS : « le contrat d'un produit de données visible et utilisable ». Contenu obligatoire : identifiant stable, propriétaire, question utilisateur servie, géographie, entités, schéma, unités, système de coordonnées ; source de chaque champ important, transformations, droits, limites de couverture ; fraîcheur utile, seuils d'alerte, comportement quand la source manque, limites d'agrégation, croisements permis ; légende, filtres, texte d'incertitude, accessibilité, budget de performance. Pour une couche actionnable, elle ajoute « les conditions de capacité, permissions nécessaires, engagements possibles et preuves attendues ».
- Règle de sens : « Un tarif affiché ne vaut pas devis ; un devis ne vaut pas acceptation. »

**Décidé.** « Le cockpit examine d'abord un exemple de décision. Si aucune mission ne dépend de la couche, celle-ci reste une exploration de laboratoire. » Une couche expérimentale peut être visible « dans un espace distinct », mais « ne doit pas être silencieusement incluse dans un classement commercial ou une recommandation opérationnelle ». Une demande d'évolution contient « le problème, les utilisateurs concernés, un résultat attendu et un coût de possession ». Une modification visuelle (échelle, couleur, seuil) « font donc partie de la version de LS ». Une régression est détectée « si le même jeu de référence conduit à une interprétation différente sans décision documentée ». Avant un croisement, le moteur vérifie la compatibilité temporelle, géographique et sémantique, et distingue « entreprise, établissement et point d'intérêt ; position observée et territoire d'activité ; prix annoncé et transaction réalisée ». « Il conserve la couverture des sources dans le résultat. »

**Ouvert.** Le budget de performance d'une couche n'est pas chiffré. Les seuils d'alerte restent à fixer par LS. Le texte ne dit pas qui arbitre entre deux couches incompatibles au-delà de LAYERS.

**Engagement.** Aucune couche ne peut être vendue ou recommandée sans exemple de décision réel. Une absence dans un annuaire « ne devient pas une preuve d'absence de service ».

## Page 9 (PDF 28) — versions conservées, puis portefeuille de couches

**Idée.** La page ferme la compatibilité en imposant la conservation des versions, puis ouvre le catalogue des seize familles.

**Chiffres et noms.** « Seize familles » (titre de section). Aucun montant.

**Définitions.** « Le résultat d'un croisement doit garder les versions exactes des couches utilisées. » Quand une source corrige un fait ancien, ATLAS peut recalculer la vue courante et conserver, « si les droits le permettent, ce que le système connaissait au moment d'une décision ». Cette distinction « évite de réécrire rétrospectivement les performances d'une recommandation ».

**Décidé.** La version exacte des couches est une preuve obligatoire du résultat d'un croisement. La vue courante et la vue connue-au-moment sont deux objets possibles, selon les droits.

**Ouvert.** La durée de conservation des vues historiques n'est pas fixée. Le régime de droits applicable à la conservation n'est pas détaillé ici.

**Engagement.** Tout croisement doit être rejouable avec les versions employées ; toute correction de source doit être distinguée d'une réécriture du passé.

## Ce que la section laisse à faire

- Écrire le modèle de LS complet (champs obligatoires) et la revue de contrat (p8).
- Fixer les seuils d'alerte et le budget de performance par couche (p8).
- Définir la politique de conservation des vues historiques (p9).
- Construire les jeux de référence pour détecter les régressions d'interprétation (p8).
