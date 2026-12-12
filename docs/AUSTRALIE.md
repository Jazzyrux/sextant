# Australie (AU) — pays n°6

**État `documented`** · 30 affirmations · 28 sources citables · verdict **utilisable tel quel**,
signé après trois passes de contrôle le 2026-12-09. Le plafond `documented` est tenu : aucun état
supérieur n'est nommé par le contrat.

## Ce qui est sur la carte

Quatre couches AU, une par donnée localisable des sources citables.

| Couche | Donnée | Sources | Licence | Cadence |
|---|---|---|---|---|
| ASIC Company Dataset | 4 468 610 sociétés, 15 colonnes ; CSV 401 762 684 o, ZIP 79 509 098 o | AU-S22, AU-S23, AU-S24 | CC BY 3.0 AU | hebdomadaire (mardi) |
| ABN Bulk Extract | 2 ZIP de 502 737 384 et 502 491 387 o ; XML jamais ouvert | AU-S18, AU-S20, AU-S21 | CC BY 3.0 AU | hebdomadaire (mardi) |
| Fiche ABN Lookup | BHP GROUP LIMITED, ABN 49 004 028 077 ; 16 674 o de HTML | AU-S14, AU-S15 | page sans licence ; jeux sous CC BY 3.0 AU | non publiée (consultée à la demande) |
| ASIC Gazette | A44/26 du 4 novembre 2026, 26 pages, 6 685 446 o | AU-S11, AU-S12 | tous droits réservés | hebdomadaire (mardi) |

**Point dérivé du centre du pays : la source ne publie aucune coordonnée.** C'est vrai des quatre
couches. Le fichier ASIC ne contient ni adresse, ni dirigeant, ni capital, ni actionnariat ; la
fiche ABN Lookup n'a pas de coordonnée ; la gazette et l'extrait en masse sont nationaux. Le point
est donc calculé sur la forme du pays (Natural Earth), et la fiche de la couche écrit la règle de
dérivation et sa date de mesure, le 2026-12-09. Trois ancres distinctes évitent que les quatre
couches se superposent : centre du pays pour le jeu ASIC et la gazette, centre de la masse
continentale pour l'extrait ABN, centre de la boîte englobante pour la fiche ABN Lookup. Aucun
point n'est inventé au niveau d'une entreprise : il n'existe pas de coordonnée par société dans
ces sources.

Deux clés sont documentées par leurs opérateurs et validées à l'échelle : ACN modulus 10
(AU-S06) et ABN modulus 89 (AU-S16), sur 4 468 610 ACN et 2 759 312 ABN renseignés, 0 échec
(AU-S24).

## Flux et cadence

| Flux | Nature | Cadence | Dernière publication observée |
|---|---|---|---|
| ASIC Company Dataset | jeu en masse | hebdomadaire (mardi) | 2026-12-08 |
| ABN Bulk Extract | jeu en masse | hebdomadaire (mardi) | 2026-12-08 (métadonnée 21:36:10Z) |
| ASIC Gazette | publication légale | hebdomadaire (mardi) | exemplaire lu : A44/26 du 2026-11-04 |

Les deux jeux sont **hebdomadaires du mardi** : « updated weekly every Tuesday » depuis le
2018-08-07 pour l'ASIC (AU-S22), « published weekly » pour l'ABN (AU-S18). **Rien n'est mensuel.
Rien n'est en temps réel.** Aucune autre cadence n'est écrite, et aucune promesse de fraîcheur
n'est faite sur le contenu de l'extrait ABN, qui n'a jamais été ouvert.

## Limites visibles

Huit points non testés. Ce ne sont pas des faits négatifs.

1. **Portail bêta ASIC** : jamais exécuté dans un navigateur ; la coquille JavaScript de 4 778 o
   ne prouve aucune donnée (AU-S04).
2. **ASIC Connect** : contenu inconnu, refus Cloudflare non contourné.
3. **Avis publiés** : contenu inconnu, réponse 202 sans corps.
4. **Contenu XML de l'extrait ABN** : jamais ouvert ; ni champs, ni qualité, ni fraîcheur.
5. **API ABN avec un GUID réel** : seul le refus sans GUID a été mesuré (AU-S17).
6. **Extraits ASIC payants** : ni achetés, ni testés (AU-S10).
7. **Noms commerciaux** : hors périmètre, non testés.
8. **Données personnelles** : Privacy Act 1988 non traité ; aucun dirigeant, aucune personne
   physique.

**Interdites de citation** : **AU-S03** (403 Cloudflare, 4 546 o, aucun contenu) et **AU-S13**
(202 sans corps, défi anti-robot). Elles restent dans la table de preuve pour montrer qu'elles ont
été testées, jamais comme preuve. **AU-S19** est utilisable mais non citée : elle n'a aucun fait
propre, son compteur est couvert par AU-S20.

La section 1274 du Corporations Act ouvre l'inspection **avec des exclusions** : ne pas la citer
sans elles (AU-S27). Les pages ASIC exigent une permission écrite hors des classes listées
(AU-S07) ; la gazette porte « Apart from any use permitted under the Copyright Act 1968, all
rights are reserved » (AU-S12).

## Attribution

**ASIC Company Dataset** et **ABN Bulk Extract** : **CC BY 3.0 AU**. L'attribution est visible
dans l'application, sur la fiche de chaque couche : source ASIC et ABR/ATO, licence, date de
mesure. L'usage massif est limité à ces deux jeux. Les pages ASIC et la gazette ne sont pas
ingérées : permission écrite requise, consultation ponctuelle avec provenance.

## Où lire les preuves

- [Dossier pays](../chain/AU/dossier/AU-dossier.md) — les 30 affirmations et les 8 limites.
- [Table de preuve](../chain/AU/dossier/AU-sources.md) — une ligne par source, code HTTP, octets, heure.
- [Dossier machine](../chain/AU/step3-dossier.json) — claims, `unverified`, `constraints`.
- [Journal de la chaîne](../chain/AU/RUNLOG.md) — quatre maillons, trois passes de contrôle.
- [Registre machine](../data/sources/layers.json) — l'entrée `AU` : état, sources citables,
  sources interdites, limites, cadence, attribution.
- [Couches AU](../src/layers/australia/) — le code des couches et de leurs fiches.
