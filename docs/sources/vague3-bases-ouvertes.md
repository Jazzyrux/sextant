# Vague 3 ATLAS — bases ouvertes lues en entier

Quatre familles demandées pour la liste `Couches` de `public/atlas/open-bases.js`.
Le module partagé `public/atlas/open-bases-v3.js` porte les outils de lecture
(CSV à séparateur variable, en-têtes accentués, XLSX, géocodage) ; il est chargé
avant DOMContentLoaded par `layers-search.js`, avec les quatre fichiers de
famille et leurs listes de ressources compressées. Chaque lecteur lit la source
jusqu'à la dernière ligne, sans plafond. Une source n'est lue qu'une fois
pendant un relevé ; les notes existantes ne sont pas reprises pour relire une
source.

## 1. Base Adresse Locale — `ouv-fr-bal`

- Source : data.gouv.fr, **446 fiches** « Base Adresse Locale » (Etalab,
  communes et intercommunalités), 42 départements : 438 CSV, 2 XLSX, 1 ZIP,
  1 PDF, 1 page portail et 3 fiches sans ressource.
- Fichier : `public/atlas/open-bases-v3-bal.js` (441 fichiers embarqués,
  713 004 655 octets).
- Volume : **2 934 894 adresses lues en entier dans 435 fichiers** ;
  2 934 865 géolocalisées par la source (longitude/latitude ou colonne
  `Coordonnées` de la fiche santé) ; **29 points dérivés au centre de la commune**
  (code INSEE, geo.api.gouv.fr). Version la plus récente par fiche retenue ;
  Nancy lue avec `,` comme séparateur ; Conflans corrigé par décalage `position`.
- Blocages chiffrés :
  - **8 fiches sans en-tête CORS en navigateur, 83 672 lignes** : Montpellier
    38 170, SERAIL.nc 5 fiches 33 839, Nanterre 10 415, Caderousse 1 248.
    Elles sont lisibles côté serveur/Node et déclarées telles quelles dans la
    fiche ; le navigateur ne peut pas les lire sans relais.
  - **6 fiches en erreur réseau/404 au relevé** : Dijon, Puy-en-Velay, Anglet,
    Pays de la Loire, Vendée, Digne-les-Bains.
  - **3 fiches sans ressource** : Saint-Étienne-les-Orgues, Saint-Maur-des-Fossés,
    Antony. **1 PDF** (Hyères) et **1 page portail** (Lannion).

## 2. Indices de réparabilité — `ouv-fr-reparabilite`

- Source : data.gouv.fr, **421 fiches** « Indice de réparabilité »
  (ministère de la Transition écologique / ADEME, metteurs sur le marché),
  495 ressources CSV/XLSX, 9 791 927 octets.
- Fichier : `public/atlas/open-bases-v3-reparabilite.js`.
- Volume : **6 199 lignes lues en entier dans 495 fichiers** ;
  851 doublons (même `id_unique` + `nom_modele`, versions antérieures) fusionnés
  en gardant la date de calcul la plus récente → **5 348 modèles uniques**.
- Points : aucune coordonnée publiée ; **5 348 points dérivés** au siège de
  l'organisation data.gouv publiante (SIRET / API Recherche d'entreprises,
  table embarquée de 51 organisations + 7 sièges complémentaires), repli
  géocodage live. Aucun échec, aucun point non placé.

## 3. Indice de durabilité téléviseur — `ouv-fr-durabilite-televiseur`

- Source : data.gouv.fr, **250 fiches** « Indice de durabilité - Téléviseur »
  (ministère de la Transition écologique / ADEME, metteurs sur le marché),
  579 ressources CSV/XLSX, 7 782 820 octets.
- Fichier : `public/atlas/open-bases-v3-durabilite.js`.
- Volume : **2 084 lignes lues en entier dans 579 fichiers** ;
  537 doublons (même `id_unique` + `nom_modele`, versions antérieures) fusionnés
  en gardant la date de calcul la plus récente → **1 547 modèles uniques**.
- Points : aucune coordonnée publiée ; **1 547 points dérivés** au siège de
  l'organisation publiante ou du metteur (SIRET / API Recherche d'entreprises,
  table embarquée, BAN-OSM pour 7 sièges sans coordonnée ou étrangers).
  Aucun échec, aucun point non placé.

## 4. Réemploi et matières recyclées — `ouv-fr-reemploi-matieres-recyclees`

- Source : data.gouv.fr, **581 fiches** « Déclaration de l'acquisition de biens
  issus du réemploi, de la réutilisation ou intégrant des matières recyclées »
  (article 58 loi AGEC), 691 ressources CSV/XLSX/XLS, 1 304 411 octets.
- Fichier : `public/atlas/open-bases-v3-reemploi.js`.
- Volume : **7 432 lignes lues en entier dans 686 fichiers** ;
  894 doublons (même SIRET + année + type de produit) fusionnés →
  **6 538 déclarations uniques**. Parseur flexible : séparateurs `;` et `,`,
  en-têtes accentués ou espacés, guillemets doubles, XLSX matriciels
  (année/SIRET/raison sociale en cellules de titre), format fixe Antibes.
- Points : aucune coordonnée publiée ; **6 538 points dérivés** au SIRET de
  l'acheteur par géocodage (API Recherche d'entreprises, table embarquée de
  475 SIRET + 116 SIRET de repli), et **38 lignes sans SIRET** placées au siège
  de l'organisation publiante (Montdidier 20, Saint-Ouen-l'Aumône 17,
  Département du Cher 1). Aucun point non placé.
- Blocages chiffrés :
  - **2 ressources en erreur** : Feyzin `.xls` ancien format binaire
    (58 880 octets) non lisible par le lecteur ZIP/XLSX ; miroir Dordogne
    `sig.dordogne.fr` en timeout (la même fiche est lue par sa ressource
    statique).
  - **1 ressource vide** sans ligne de données : ancienne version Maisons-Alfort
    (en-tête seul) ; la version 2026 (1 ligne) et Montigny (16 lignes) sont lues.
  - **2 ressources DECP hors schéma AGEC** (Communauté de communes, La
    Copechagnière), non comptées comme déclarations.

## 5. Vérification (100 valeurs tirées au hasard par source)

Une valeur est tirée au hasard dans les enregistrements de chaque couche avec
une graine déterministe, puis comparée à la source lue (clé SIRET + année +
type pour le réemploi ; `nom_modele` + metteur + catégorie + note pour les
indices ; adresse + code INSEE pour la BAL). Le contrôle ne prend que 100
valeurs par source, jamais 100 % des points.

| Source | Vérification |
| --- | ---: |
| Base Adresse Locale | 100/100 |
| Indices de réparabilité | 100/100 |
| Indice de durabilité téléviseur | 100/100 |
| Réemploi et matières recyclées | 100/100 |

Contrôles du dépôt : `npm run lint:atlas` — 0 ; `npm run check:boundaries` — 0 ;
`npm run build` — 0.
