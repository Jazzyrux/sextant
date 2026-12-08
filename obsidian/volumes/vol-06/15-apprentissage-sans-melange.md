---
volume: 06
section: 15
titre: "Faire apprendre le réseau sans mélanger les données"
pages_source: "110-111"
pages_internes: "13-14 / 17"
statut: proposition
theme: "apprentissage, séparation des données, versions de modèles"
---

# §15 — Faire apprendre le réseau sans mélanger les données

## Ce que dit la section

Le réseau produirait « des expériences économiques précieuses » : taux d'acceptation, délais de vente, qualité de livraison, causes de retour, contraintes locales. Ces traces pourraient améliorer ATLAS, « mais leur usage passerait par les interfaces du volume 04 ». « Le partage de connaissance ne signifierait pas la mise en commun automatique de toutes les informations clients. »

**Dossier de transmission.** Une cellule transmettrait un dossier comportant : origine, date, droits, contexte, intervention et résultat. « Les événements réels resteraient séparés des simulations et exemples synthétiques. » Les expériences infructueuses seraient conservées « pour éviter un biais de sélection ». Interdiction méthodologique : les résultats d'une cellule ne seraient pas utilisés « pour entraîner puis évaluer le même modèle sur des exemples presque identiques ».

**Ce qui se transfère.** Les apprentissages transférables pourraient être « une procédure de qualification, une meilleure estimation de délais ou une règle d'abstention ». Les identifiants, documents privés et secrets resteraient isolés. « Un adaptateur entraîné sur des données réservées ne serait pas cloné vers une autre cellule sans examen des droits. »

**Versions.** L'amélioration d'un modèle suivrait **DV, ER, MC et REL** avec évaluation indépendante. Une cellule pourrait adopter automatiquement une version approuvée pour son périmètre, « avec canari et restauration ». Enfin : « Une hausse de performance commerciale ne serait pas attribuée au modèle sans considérer prix, saison, budget et évolution du marché. »

## Détail page par page

### Page 110 of 114 — page 13 / 17

La page commence par la fin du §13, contient le §14 (voir [[14-infrastructure-isolee]]), puis ouvre le §15 : la liste des traces économiques, le renvoi aux interfaces du volume 04, et la phrase sur le partage de connaissance qui n'est pas une mise en commun automatique des informations clients.

### Page 111 of 114 — page 14 / 17

Fin du §15 :

- le dossier origine / date / droits / contexte / intervention / résultat ;
- la séparation entre événements réels et simulations ;
- la conservation des expériences infructueuses ;
- l'interdiction d'entraîner puis d'évaluer sur des exemples presque identiques ;
- les trois exemples d'apprentissages transférables ;
- l'isolation des identifiants, documents privés et secrets ;
- l'adaptateur non cloné sans examen des droits ;
- la chaîne DV / ER / MC / REL, l'adoption automatique d'une version approuvée avec canari et restauration ;
- la mise en garde sur l'attribution d'une hausse commerciale au modèle.

La page enchaîne sur le §16 (interfaces) — voir [[16-interfaces-equipes]].

## Ce qui est décidé (au titre de la conception)

- Un dossier de transmission a six champs obligatoires (origine, date, droits, contexte, intervention, résultat).
- Les échecs se conservent ; les simulations restent étiquetées.
- Un adaptateur entraîné sur des données réservées ne se clone pas sans examen des droits.
- Toute amélioration de modèle passe par DV, ER, MC et REL avec évaluation indépendante.
- Une hausse commerciale ne s'attribue pas au modèle seule.

## Ce qui reste ouvert

- Le volume 04 n'est pas détaillé ici : les interfaces d'usage des traces sont **non vérifiées** dans ce volume.
- Les sigles DV, ER, MC, REL ne sont pas définis dans ce volume (voir §16 pour leur circulation).
- Aucune fréquence de réentraînement, aucun seuil de canari, aucune durée de restauration.
- Le texte ne dit pas qui prononce l'« examen des droits » avant clonage d'un adaptateur.
- Aucune méthode d'attribution (prix, saison, budget, marché) n'est fournie.

## Engagement créé

- Conserver les expériences négatives avec leurs droits et leur contexte.
- Ne jamais évaluer un modèle sur les exemples qui l'ont entraîné.
- Ne pas cloner un adaptateur sans examen des droits.

## Voir aussi

- [[09-produits-numeriques-donnees]] — droits sur les données commercialisées
- [[14-infrastructure-isolee]] — isolation des secrets et des identifiants
- [[16-interfaces-equipes]] — circulation de DV, ER, MC, REL
- [[18-backlog-trajectoire]] — le « transfert vers ML » comme livrable
