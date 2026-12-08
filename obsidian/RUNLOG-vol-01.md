# RUNLOG — passe volume 01

Date de la passe : 8 décembre 2026.
Volume traité : 01 du dossier ATLAS / STARNET, pages 1 à 19 du PDF (sur 114).
Source : `vol-01.txt`, texte intégral fourni dans la conversation (44 061 octets, 42 735
caractères, non tronqué).

## 1. Point de départ

- Le dossier de travail ne contenait qu'un fichier : `ATLAS_STARNET_Dossier_complet 1.pdf`.
- `obsidian/volumes/vol-01/` **n'existait pas**. Il n'y avait donc aucune passe légère à reprendre,
  aucun mélange de standards à corriger : la passe est partie du texte seul.
- `docs/TEAM-PLAYBOOK.md` **est absent** du dépôt. `.claude/skills/` **est absent** du dépôt. Les
  trois rôles demandés (lecteurs de page, éditeur, vérificateur) ont donc été appliqués
  directement, sans les fichiers d'équipe. Aucune règle de playbook n'a été inventée.

## 2. Méthode

1. **Lecture sans troncature.** Le texte a été lu en trois passages continus (0 → 16 000,
   16 000 → 32 000, 32 000 → fin). Aucun passage n'a été coupé. La fin du volume est atteinte à
   42 735 caractères, avec le marqueur `-- 19 of 114 --`.
2. **Découpage du travail, pas du texte.** Le volume a été découpé en quatre blocs de lecture :
   pages 1-5 (cadrage et ruptures 1 à 5), pages 6-9 (information, mémoire, options, marché),
   pages 10-13 (interface, noyau, technique, démonstration), pages 14-19 (pilote, économie,
   extensions, décisions, références).
3. **Rattachement page par page.** Chaque affirmation des notes porte une page entre parenthèses.
   La règle appliquée : une affirmation sans numéro de page est supprimée, ou marquée
   « non vérifié ».
4. **Fusion.** Une note par section numérotée, plus une note pour la couverture dans l'index et une
   note pour les références. Les pages partagées par deux sections apparaissent dans les deux
   notes, avec le même contenu de page, jamais deux versions différentes.
5. **Vérification.** Contrôle final : 19 pages sources, 19 lignes dans `COUVERTURE.md`, 19 notes de
   section. Toute citation directe a été relue contre le texte.

## 3. Ce que la passe a produit

| Fichier | Rôle |
|---|---|
| `00-index.md` | Plan du volume, wikilinks, résumé de la page 1, trois niveaux de confiance |
| `01-…` à `18-…` | Une note par section numérotée du dossier |
| `19-references.md` | Les onze références, avec la limite que chacune ne prouve pas |
| `TACHES.md` | 58 tâches déduites, avec origine, dépendance et risque |
| `COUVERTURE.md` | Tableau des 19 pages, note de couverture, contenu en une ligne |

Total : **20 notes** (index + 19 sections), **58 tâches**, **19 pages couvertes**.

## 4. Décisions d'édition

- **Une note par section numérotée**, et non par page. Les sections 2, 7 et 10 tiennent sur une page
  ou moins ; une note par page aurait créé des notes vides ou dupliquées. Les 19 pages restent
  couvertes : le tableau `COUVERTURE.md` fait foi.
- **La page 1 n'a pas de note de section.** C'est une couverture, sans numéro de section. Son
  contenu est résumé dans `00-index.md`, et la ligne 1 du tableau de couverture y renvoie.
- **Les références ont une note à part** (`19-references.md`), parce qu'elles portent du contenu
  (onze dates, onze limites) et non un simple renvoi. Le volume les place hors numérotation.
- **Les pages 18 et 19 sont déclarées « de service »** dans `COUVERTURE.md`. Elles ne sont pas
  vides : elles contiennent les références 1 à 11.
- **Le décompte des objets du noyau est de sept** (p. 10-11), et non de huit. Une première rédaction
  avait écrit « huit » ; elle a été corrigée contre le tableau du texte.
- **Les montants restent étiquetés fictifs.** 6 000 / 12 000 / 4 200 / 5 400 / 1 200 / 500 / 700 AUD
  (p. 6) et 3 000 / 150 / 75 / 6 / 4 / 10 / 20 / 115 / 35 / 2 850 AUD (p. 15) sont repris avec la
  mention « exemple » ou « fictif » du texte. Aucun n'est présenté comme une mesure.

## 5. Ce que la passe a écarté, et pourquoi

- **Aucune note antérieure n'a été conservée** : il n'y en avait pas. Rien n'a donc été jeté pour
  cause de double standard.
- **Aucune synthèse transversale n'a été ajoutée.** Les recoupements entre sections (par exemple le
  mandat en p. 5, 8, 12 et 17) sont signalés dans les notes, sans note de synthèse : elle aurait
  introduit des affirmations sans page unique.
- **Aucun chiffre n'a été calculé par la passe.** Les seules opérations reproduites sont celles du
  texte (150 − 115 = 35 ; 25 + 15 = 40). Aucun taux, aucune moyenne, aucune projection n'a été
  ajoutée.
- **Aucune donnée de marché, de prix ou de concurrence n'a été ajoutée.** Le volume n'en contient
  pas ; les notes le disent « non vérifié » au lieu de compléter par des sources externes.
- **Aucune recherche web n'a été faite.** La consigne interdit d'inventer ; elle ne demande pas de
  vérifier les URL. Les onze références sont reprises telles quelles, avec leurs dates, et l'état
  « non vérifié » s'applique à leur consultation indépendante.
- **Aucun fichier hors périmètre n'a été touché** : ni code, ni tests, ni données, ni le PDF.

## 6. Points laissés ouverts, repris du texte

Ces points sont dans les notes avec la mention « non vérifié ». Ils ne sont pas des oublis de la
passe :

- aucun seuil de succès pour les six mesures du pilote (p. 14-15) ;
- aucun prix, aucun taux de commission réel, aucun coût fixe (p. 15-16) ;
- aucun nombre de missions, de partenaires ou de clients pour le pilote (p. 14) ;
- aucune durée de conservation des données (p. 11) ;
- aucune version des protocoles A2A, UCP et AP2 (p. 11) ;
- aucun format de mandat, alors que le mandat conditionne l'exécution (p. 5, 8, 12, 17) ;
- aucune définition du « noyau éprouvé » qui autorise les extensions (p. 16-17).

## 7. État de la couverture

19 pages sur 19. Aucune page vide. Aucune page sans note. Détail dans `COUVERTURE.md`.
