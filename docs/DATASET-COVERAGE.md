# Couverture des jeux de données, source par source

Généré le 2026-11-29T15:52:57.806Z par `scripts/business-coverage-report.mjs`.

Chaque chiffre vient d’une requête sur `.gev/census.sqlite` et `.gev/business.sqlite`. La colonne « annoncée » reprend le catalogue (`bulkDirectories.js`) : elle décrit ce que la source publie, pas ce que nous avons importé. « Mesurée » est le rapport entre les lignes effectivement dans le carnet et les lignes présentes dans le recensement.

## Totaux

| Mesure | Valeur |
| --- | ---: |
| Lignes dans le recensement | 59 823 837 |
| Lignes dans le carnet | 59 454 896 |
| Dont localisées | 384 555 |
| Sources complètes | 13 |
| Sources tronquées | 4 |
| Sources bloquées | 3 |
| Sources absentes | 9 |

## Sources

| Source | Pays | Recensement | Carnet | Manquant | Mesurée | Statut | Tentatives | Dernière erreur |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| `sirene` | FR | 30 279 536 | 30 279 536 | 0 | 100.0 % | complete | 15 | The operation was aborted due to timeout |
| `australia-abn` | AU | 9 425 723 | 9 425 723 | 0 | 100.0 % | complete | 25 | — |
| `japan-nta` | JP | 5 850 621 | 5 850 621 | 0 | 100.0 % | complete | 22 | Collecte infranationale OpenStreetMap : partielle, jamais un registre complet. |
| `companieshouse` | GB | 5 711 779 | 5 711 779 | 0 | 100.0 % | complete | 15 | Bexley: The operation was aborted due to timeout |
| `singapore-acra` | SG | 2 133 906 | 2 133 906 | 0 | 100.0 % | complete | 22 | Cannot read properties of undefined (reading 'name') |
| `colombia-rues` | CO | 1 329 387 | 1 329 387 | 0 | 100.0 % | complete | 13 | — |
| `brreg-enheter` | NO | 1 296 236 | 1 296 228 | 8 | 100.0 % | truncated | 21 | Collecte infranationale OpenStreetMap : partielle, jamais un registre complet. |
| `ireland-cro` | IE | 829 416 | 829 416 | 0 | 100.0 % | complete | 3 | — |
| `ukraine-edr` | UA | 687 182 | 996 | 686 186 | 0.1 % | truncated | 13 | resolve ukraine-edr: HTTP 403 |
| `germany-offeneregister` | DE | 667 390 | 667 390 | 0 | 100.0 % | complete | 26 | Collecte infranationale OpenStreetMap : partielle, jamais un registre complet. |
| `canada-federal` | CA | 645 453 | 645 453 | 0 | 100.0 % | complete | 18 | Collecte infranationale OpenStreetMap : partielle, jamais un registre complet. |
| `chile-res` | CL | 402 723 | 402 723 | 0 | 100.0 % | complete | 19 | The operation was aborted due to timeout |
| `estonia-ariregister` | EE | 381 556 | 381 556 | 0 | 100.0 % | complete | 1 | — |
| `mexico-denue` | MX | 68 423 | 68 423 | 0 | 100.0 % | complete | 16 | Collecte infranationale OpenStreetMap : partielle, jamais un registre complet. |
| `australia-asic` | AU | 61 501 | 0 | 61 501 | 0.0 % | truncated | 0 | — |
| `osm-subdivision` | — | 52 006 | 50 455 | 1 551 | 97.0 % | truncated | 0 | — |
| `ny-active` | US | 999 | 999 | 0 | 100.0 % | complete | 21 | Iowa: The operation was aborted due to timeout |
| `ai` | — | 0 | 0 | 0 | — | absent | 0 | modèle deepseek-r1:32b absent (installés : qwen3.5:latest) — ollama pull deepseek-r1:32b |
| `annuaire` | — | 0 | 1 514 | 0 | — | ahead | 0 | — |
| `ares` | — | 0 | 109 | 0 | — | ahead | 0 | The operation was aborted due to timeout |
| `brasilapi` | — | 0 | 0 | 0 | — | absent | 0 | — |
| `brreg` | — | 0 | 1 901 | 0 | — | ahead | 0 | — |
| `brreg-underenheter` | NO | 0 | 0 | 0 | — | absent | 0 | — |
| `census-promotion` | — | 0 | 0 | 0 | — | absent | 0 | — |
| `ckan` | — | 0 | 10 544 | 0 | — | ahead | 0 | — |
| `cnpj` | BR | 0 | 0 | 0 | — | blocked | 31 | The operation was aborted due to timeout |
| `dataset` | — | 0 | 0 | 0 | — | absent | 0 | — |
| `demo` | — | 0 | 22 | 0 | — | ahead | 0 | — |
| `file` | — | 0 | 0 | 0 | — | absent | 0 | — |
| `gleif` | world | 0 | 264 305 | 0 | — | ahead | 0 | — |
| `manual` | — | 0 | 2 | 0 | — | ahead | 0 | — |
| `mcp` | — | 0 | 600 | 0 | — | ahead | 0 | MCP injoignable (FETCH) : transport : fetch failed (ENOTFOUND) |
| `netherlands-kvk` | NL | 0 | 0 | 0 | — | absent | 0 | — |
| `osm` | — | 0 | 101 065 | 0 | — | ahead | 0 | Overpass injoignable — délai dépassé sur 4 miroirs |
| `prh` | — | 0 | 187 | 0 | — | ahead | 0 | — |
| `prh-ytj` | FI | 0 | 0 | 0 | — | blocked | 15 | PRH / YTJ — toutes les entreprises finlandaises: téléchargement interrompu après 2 Mo en 514 s — terminated. Reprise pos |
| `sec` | — | 0 | 56 | 0 | — | ahead | 0 | — |
| `sec-edgar` | US | 0 | 0 | 0 | — | absent | 0 | — |
| `spain-borme` | ES | 0 | 0 | 0 | — | absent | 0 | — |
| `taiwan-tax` | TW | 0 | 0 | 0 | — | blocked | 17 | Collecte infranationale OpenStreetMap : partielle, jamais un registre complet. |

## CNPJ — registre séparé

Le CNPJ brésilien est importé dans `D:\sextant-db\census-cnpj.sqlite`, pas dans `.gev/business.sqlite` : ses lignes ne sont donc pas ajoutées aux totaux du carnet.

| Mesure | Valeur |
| --- | ---: |
| Lignes CNPJ mesurées | 13 539 997 |
| Fichiers terminés | 0 |
| Archives dans la file | 10 |
| Fichier courant | Empresas0.zip · reading · offset 13 540 000 |
| Dernier reçu | aucun (fichier en cours) |
| État courant | Empresas0.zip · reading · 13 540 000 lues |

| Fichier | Lues | Écrites | Insérées | Octets | SHA-256 | Validé le |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| `Empresas0.zip` | 13 540 000 | 13 539 997 | 1 339 997 | 580 989 288 | `f36cb562cf6e21aa…` | — |

> Point de reprise après 12 940 000 lignes lues : 12 939 997 mappées/écrites, 3 non mappées, 739 997 insertions nettes mesurées (base 12 939 997, 0 doublon source:id). Fichier 0 non terminé ; archive conservée ; aucun reçu final. Les lignes éventuellement commitées sans checkpoint seront rejouées en insert-only.

## Derniers imports par produit (registre de l’armée)

Lues et écrites viennent du résultat d’import consigné dans `.gev/agents/census-corps.json`, pas d’une estimation. « Plafond » signale un import arrêté par une limite explicite : le compte peut alors être complet côté recensement et incomplet côté registre publié.

| Produit | Pays | Statut | Lues | Écrites | Ignorées | Octets | Plafond | Fini le |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `sirene` | FR | imported | 30 280 224 | 30 279 536 | 688 | 984 970 049 | — | 2026-11-29T11:17 |
| `australia-abn` | AU | imported | 20 682 894 | 9 425 723 | 11 257 171 | 0 | — | 2026-11-26T11:04 |
| `japan-nta` | JP | imported | 5 850 621 | 5 850 621 | 0 | 0 | — | 2026-11-18T01:53 |
| `companieshouse` | GB | imported | 5 711 780 | 5 711 779 | 1 | 494 554 856 | — | 2026-11-17T23:39 |
| `singapore-acra` | SG | imported | 2 133 907 | 2 133 906 | 1 | 234 941 248 | — | 2026-11-21T02:47 |
| `colombia-rues` | CO | imported | 195 433 | 1 329 387 | 5 | 56 418 359 | — | 2026-11-21T06:08 |
| `brreg-enheter` | NO | imported | 1 479 514 | 1 296 236 | 174 726 | 155 365 018 | — | 2026-11-28T00:37 |
| `ireland-cro` | IE | imported | 829 421 | 829 416 | 0 | 47 739 425 | — | 2026-11-17T10:34 |
| `ukraine-edr` | UA | imported | 9 104 361 | 687 182 | 3 | 0 | — | 2026-11-29T05:02 |
| `germany-offeneregister` | DE | imported | 634 015 | 667 390 | 1 | 260 455 433 | — | 2026-11-21T06:24 |
| `canada-federal` | CA | imported | 645 457 | 645 453 | 4 | 103 795 087 | — | 2026-11-17T08:43 |
| `estonia-ariregister` | EE | imported | 381 556 | 381 556 | 0 | 18 697 486 | — | 2026-11-17T09:28 |
| `mexico-denue` | MX | imported | 68 423 | 68 423 | 0 | 6 743 965 | — | 2026-11-17T14:27 |
| `ny-active` | US | imported | 1 000 | 999 | 1 | 241 574 | — | 2026-11-17T21:13 |
| `australia-asic` | AU | importing | 0 | 0 | 0 | 0 | — | — |
| `cnpj` | BR | failed | 0 | 0 | 0 | 0 | — | — |
| `chile-res` | CL | importing | 0 | 0 | 0 | 0 | — | — |
| `spain-borme` | ES | pending | 0 | 0 | 0 | 0 | — | — |
| `prh-ytj` | FI | importing | 0 | 0 | 0 | 0 | — | — |
| `netherlands-kvk` | NL | pending | 0 | 0 | 0 | 0 | — | — |
| `brreg-underenheter` | NO | pending | 0 | 0 | 0 | 0 | — | — |
| `taiwan-tax` | TW | imported | 1 716 113 | 0 | 1 716 113 | 322 743 629 | — | 2026-11-21T03:47 |
| `sec-edgar` | US | pending | 0 | 0 | 0 | 0 | — | — |

## Champs et doublons de nom

Non recalculés dans ce passage : les taux de remplissage par champ et les groupes `(source, nom normalisé, pays)` exigent un balayage complet de 59 M lignes, celui-là même qui empêchait le rapport de se terminer. Aucun chiffre antérieur n’est repris à leur place.

## Sources sans aucune ligne

| Source | Pays | Recensement | Tentatives | Erreur |
| --- | --- | ---: | ---: | --- |
| `australia-asic` | AU | 61 501 | 0 | — |
| `ai` | — | 0 | 0 | modèle deepseek-r1:32b absent (installés : qwen3.5:latest) — ollama pull deepseek-r1:32b |
| `brasilapi` | — | 0 | 0 | — |
| `brreg-underenheter` | NO | 0 | 0 | — |
| `census-promotion` | — | 0 | 0 | — |
| `cnpj` | BR | 0 | 31 | The operation was aborted due to timeout |
| `dataset` | — | 0 | 0 | — |
| `file` | — | 0 | 0 | — |
| `netherlands-kvk` | NL | 0 | 0 | — |
| `prh-ytj` | FI | 0 | 15 | PRH / YTJ — toutes les entreprises finlandaises: téléchargement interrompu après 2 Mo en 514 s — terminated. Reprise possible depuis le fichier partiel. |
| `sec-edgar` | US | 0 | 0 | — |
| `spain-borme` | ES | 0 | 0 | — |
| `taiwan-tax` | TW | 0 | 17 | Collecte infranationale OpenStreetMap : partielle, jamais un registre complet. |

## Méthode

- `promoted` : `SELECT COUNT(*) FROM companies GROUP BY source` sur le carnet.
- `totalInCensus` : même requête sur le recensement, attaché en lecture seule.
- `truncated` : `totalInCensus > promoted`. Aucune valeur n’est déclarée à la main.
- `attempts` / `lastError` : état de l’armée d’acquisition (`.gev/agents/country-acquisition.json`), par produit. C’est ce qui rend visible une source jamais importée, comme SIRENE.
- Durée de génération : 12 s.

