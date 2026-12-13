# Cadastre — la mesure nationale, et ce qui bloque

Mesure du 13 décembre 2026 par `scripts/france/cadastre-mesure.mjs` : pour
chaque département, la taille publiée de l'archive GeoJSON (HEAD) et le nombre
de parcelles annoncé par le WFS (`resulttype=hits`, filtre `code_dep`). Aucun
objet téléchargé : c'est une mesure de volume, pas une lecture de géométrie.

## Ce que la mesure dit

| Mesure | Valeur |
| --- | ---: |
| Départements mesurés | 102 |
| Départements dont le WFS donne le compte | 87 |
| Parcelles annoncées sur ces 87 | 85 274 915 |
| Octets d'archives publiées, tous départements | 13 065 750 289 (13,07 Go gzip) |
| Échecs de requête | 0 (aucune requête en erreur, délai 45 s, trois essais) |

Le plus gros département mesuré est le 33 (Gironde) : 1 991 044 parcelles.
Le 59 en porte 1 887 131, le 24 1 861 320.

**Quinze départements rendent `0` au filtre `code_dep`** : 01 à 09 et 971 à
976. Le même filtre rend 367 300 pour `2A` et plus d'un million pour `13` et
`24`. Le filtre n'est donc pas faux en soi : ces quinze valeurs ne sont pas
publiées par cette couche du WFS. Leur compte doit venir de l'archive elle-même,
pas du WFS. Tant qu'il manque, le total national n'est pas annoncé : 85 274 915
est le compte des 87 départements qui répondent, pas le compte de la France.

## Ce qui bloque la publication des parcelles

Les archives publiées pèsent **13,07 Go gzip** pour la France entière. Une
parcelle publiée en contour compact coûte environ 45 octets ; à 85 millions de
parcelles déjà comptées, le relevé compact dépasse **3,8 Go**, soit plus de
190 morceaux de 20 Mio. Aujourd'hui, le plus gros relevé servi par le site est
`france-rail` : 70 950 003 octets en 4 morceaux.

Produire le parcellaire entier demande donc trois choses qui ne sont pas dans
ce dépôt :

1. **Du temps de lecture** : 13,07 Go à télécharger et à relire en flux, plus de
   100 millions de parcelles à convertir. Sur cette machine, un département de
   160 Mo prend environ 45 s ; la France entière dépasse l'heure de calcul pur.
2. **De la place** : le magasin brut fait 13,07 Go, le relevé compact plus de
   3,8 Go. Le disque du poste de travail en a 28 Go libres, et le site n'a pas
   de serveur : il sert des fichiers.
3. **Un arbitrage de Jules** : publier 3,8 Go de parcelles dans le dépôt et dans
   l'image publiée, ou choisir une maille de parcelles par département avec la
   géométrie gardée à la demande. Aucune des deux n'est décidée.

Le découpage lui-même est prêt : `scripts/france/cadastre-lire.mjs` lit un
département en flux sans charger le document, vérifie `numberMatched` contre les
parcelles lues, et garde la géométrie d'origine. Le format à écrire est celui de
`france-rail.parts.json` : compte, objets par morceau, octets, `sha256`,
`maxPartBytes`, et un morceau manquant qui lève une erreur nommée.

## État de la couche

`public/data/layers/fr-cadastre-parcels.json` reste la fenêtre de Montpellier
lue le 13 décembre : 17 537 parcelles, posées à leur centroïde. Elle n'est pas
présentée comme la France entière.

## Fichiers

- `scripts/france/cadastre-mesure.mjs` — mesure parallèle, délais bornés.
- `scripts/france/cadastre-lire.mjs` — lecture d'un département en flux.
- `public/data/layers/france/cadastre/index.json` — la mesure, département par département.

## Publié au 13 décembre 2026

- **12 départements lus en entier** : 2A, 75, 90, 92, 93, 94, 95, 971, 972, 973, 974, 976.
  2 787 793 parcelles, 52 morceaux sous 20 Mio, 963 903 502 octets, un `sha256` par morceau.
- **90 départements restants**, nommés dans `public/data/layers/france-cadastre/etat.json`.
- **2B ne passe pas** : son archive décompressée fait 661 542 933 octets, au-delà d'une chaîne
  Node (512 Mo). Le message le dit ; la suite est de lire ses archives communales.
- **975 n'a pas d'archive** : `HTTP 404` sur le chemin Etalab. Ce n'est pas un plafond de notre
  lecture, c'est une source absente.
- **Écart WFS** : l'archive et le WFS ne sortent pas du même millésime (90 : 137 698 au WFS,
  137 793 dans l'archive). L'écart est écrit dans l'index, jamais masqué.

## Captures à 390 px

`docs/france/captures/` : `dvf-390.png`, `cadastre-390.png`, `georisques-390.png`, prises sur le
build local servi par `vite preview` (le site publié n'a pas d'URL connue dans ce dépôt).
