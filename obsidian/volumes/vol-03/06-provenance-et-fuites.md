---
volume: "03"
section: "6 — Provenance et prévention des fuites"
pages_source: "49"
statut: proposition
theme: "provenance, dates de connaissance, partitions temporelles et spatiales, fuite"
---

# 6 — Provenance et prévention des fuites

> PDF p. 49 · document p. 8/18. Statut : proposition.

## Ce que dit la page

Le laboratoire conserve la différence entre la **date d'un événement** et la **date à laquelle l'information était connue**. Les dérivations sont tracées. Les partitions temporelles et spatiales empêchent qu'une information de test ou future entre dans l'analyse. Le rapport publie la carte des partitions.

## Détail page par page

### p. 49 — Dates, PROV, partitions, interdits

- **Idée.** Une prévision passée ne doit utiliser que ce qui était accessible à la date de décision.
- **Citation clé.** « Une base corrigée après coup peut améliorer l'histoire connue sans être admissible comme entrée d'une prévision passée. »
- **Définition — provenance.** Les dérivations relient « données brutes, nettoyage, agrégation, analyse et graphique final ». La famille W3C PROV fournit un modèle pour décrire entités, activités et agents associés à la production d'informations. Limite posée : « Cette traçabilité établit un parcours ; elle ne garantit pas que la source disait vrai » [1].
- **Partitions temporelles.** Elles séparent apprentissage, réglage et évaluation. Elles prévoient un intervalle lorsque les fenêtres de variables ou de résultats se chevauchent. Normalisations, imputations et choix de variables sont ajustés « sur la partie autorisée ». La documentation scikit-learn distingue validation temporelle et séparation par groupes ; ces outils doivent être configurés selon le phénomène étudié [8].
- **Séparation spatiale.** Elle garde ensemble les observations trop liées : « même entreprise, même flotte, même quai ou zones voisines partageant les mêmes conditions ». Selon la question, le test réserve un opérateur, un bassin ou une région entière. Une zone tampon est définie à partir d'une justification métier ou d'une portée de dépendance estimée sur les données autorisées.
- **Publication.** Le rapport publie « la carte des partitions et le contrôle des identités communes ».
- **Interdits.** Le laboratoire interdit de choisir « la distance tampon, les exclusions ou le pays de test parce qu'ils produisent le résultat préféré ». Les données de test « ne deviennent pas un jeu de réglage réutilisé indéfiniment ».
- **Chiffres et identifiants.** Aucun chiffre ; références [1] W3C PROV et [8] scikit-learn Cross-validation.
- **Ce qui reste ouvert.** Aucune taille d'intervalle ni largeur de zone tampon n'est fixée : elles se justifient au cas par cas.
- **Engagement créé.** Documenter `event_time` / `known_at`, publier la carte des partitions et geler l'usage du test.

## Ce qui reste ouvert

- Méthode de calcul de la portée de dépendance spatiale (p. 49).
- Contrôle effectif de l'absence de fuite avant livraison (p. 49, repris p. 56).
- Conservation des schémas de provenance dans le temps (p. 49).

## Engagements créés

- Séparer date d'événement et date de connaissance (p. 49).
- Tracer chaque dérivation jusqu'au graphique final (p. 49).
- Justifier les partitions et les zones tampon sans les choisir d'après le résultat (p. 49).
- Ne pas réutiliser indéfiniment le test comme jeu de réglage (p. 49).
