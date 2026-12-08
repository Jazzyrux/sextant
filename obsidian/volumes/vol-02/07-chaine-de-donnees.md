---
volume: 02
section: 7
titre: "Chaîne de données et qualité"
pages_source: [14]
pages_pdf: "33"
statut: proposition
theme: "Étapes de la chaîne, provenance, contrôles, identité, reprises, seuils de publication"
---

# 7 — Chaîne de données et qualité

Page 14 (la page commence par la fin de la section 6 : le premier backlog).

## Page 14 (PDF 33) — premier backlog, chaîne, provenance, contrôles, seuils

**Idée.** La page fixe le premier backlog de découverte, puis décrit la chaîne de données en six étapes et les règles qui rendent un résultat explicable.

**Chiffres et noms.** Cinq cibles de premier backlog : « les registres d'entreprises du pays pilote, des capacités nautiques déclarées par des partenaires, une météo adaptée aux missions, un catalogue géographique autorisé et un connecteur de réservation en environnement de test ». Six étapes de chaîne : réception brute, validation, normalisation, identité, enrichissement, publication. Trois familles de contrôles : déterministes, statistiques, humains. Référence [8] (W3C PROV).

**Définitions.**
- Chaîne : « La réception conserve les octets ou une empreinte et une référence lorsque la copie n'est pas autorisée. La normalisation ajoute unités, langues, coordonnées et temps sans effacer l'original. Chaque transformation produit une DV liée à son code, ses paramètres et ses sources. Une erreur corrigée reste explicable. »
- Provenance : « un graphe reliant données, activités de transformation et responsables ». « La famille W3C PROV fournit un modèle d'échange pour représenter ces relations. » Limite posée : « Le modèle de provenance ne démontre pas que la source était vraie ; il documente comment le résultat a été produit. »
- Contrôles déterministes : identifiants, schéma, coordonnées plausibles, géométrie valide, unités, plages temporelles, doublons, champs obligatoires. Contrôles statistiques : « ruptures de volume, déplacement de distribution et chute de couverture ». Contrôles humains : « les cas ambigus et un échantillon stratifié par région, langue et type d'entité ». Le résultat conserve séparément « complétude, exactitude observée, fraîcheur et couverture ».
- Règle d'identité : elle « propose des correspondances plutôt que de fusionner irréversiblement des objets ». « Les homonymes, changements d'exploitant et établissements multiples sont des cas de recette obligatoires. » « Le coût d'un faux rapprochement dépend de l'usage : une carte exploratoire et une mission contractuelle ne peuvent pas adopter automatiquement le même seuil. »
- Reprises : « Les reprises doivent être idempotentes : rejouer un lot ne doit pas multiplier les entités ou les actions. Un événement tardif corrige la période pertinente ; il ne devient pas un événement présent. Les suppressions et retraits de droits se propagent aux caches, index et produits dérivés concernés. » « ATL-DATA documente les exceptions légitimes et vérifie leur application avec ATL-TRUST. »

**Décidé.** Cinq premières cibles de backlog, chacune avec « un propriétaire et un usage mesurable ». « Les flux mondiaux spectaculaires entrent ensuite s'ils servent une décision, avec coût et droits démontrés. » Seuils initiaux : ils sont « absolus pour la présence d'un propriétaire, d'une version et d'une décision de droits sur les données productives ». Les seuils de complétude ou de précision sont « définis par LS et mission ». « Le système bloque la publication lorsqu'une défaillance peut changer une décision essentielle. » « Une baisse non critique peut produire un service dégradé visible avec une date de prochaine revue. »

**Ouvert.** Les valeurs de complétude et de précision ne sont pas données ; elles dépendent de la couche et de la mission. La périodicité des contrôles humains n'est pas fixée. La méthode de propagation des retraits de droits vers les caches n'est pas décrite.

**Engagement.** Aucune donnée productive sans propriétaire, version et décision de droits. Aucune transformation ne doit effacer l'original ni rendre une erreur inexplicable.

## Ce que la section laisse à faire

- Écrire le schéma de provenance et l'implémenter pour chaque transformation (p14).
- Définir les cas de recette obligatoires d'identité : homonymes, changements d'exploitant, établissements multiples (p14).
- Fixer les seuils de complétude et de précision par LS et par mission (p14).
- Tester l'idempotence des reprises et la propagation des retraits de droits (p14).
