# Étape 81 — dossiers métier génériques, sites nationaux et outre-mer

- Date : 2026-12-24 (UTC). Base prod : https://sextant-application-wgbp6l.freebuff.site

## 1. Sites nationaux servis en prod (5 communes)

| Commune | HTTP | Sites | Périmètres | Extrait nom / date / URL source |
|---|---:|---:|---:|---|
| Ajaccio (2A004) | 200 | 21 | 21 | AC2_Escalier du Roi d'Aragon · 20150101 · https://georchestra.dreal-corse.din.developpement-durable.gouv.fr/geos |
| Quimper (29232) | 200 | 164 | 164 | IMMEUBLES DE LA PLACE TERRE-AU-DUC · 19621226 · https://geobretagne.fr/geoserver/dreal_b/ows?service=WFS&version=1.1.0 |
| Clermont-Ferrand (63113) | 200 | 20 | 20 | Gorges de la Monne · None · https://catalogue.open-datara.fr/api/data/b30b7550-31d2-11df-80a3-0030 |
| Strasbourg (67482) | 200 | 80 | 80 | ********** · None · https://atom.geo-ide.developpement-durable.gouv.fr/atomArchive/GetReso |
| Lille (59350) | 200 | 371 | 371 | BUSIGNY · None · https://atom.geo-ide.developpement-durable.gouv.fr/atomArchive/GetReso |

Détail : `captures/e81-sites-5-communes-prod.json`. Chaque département testé renvoie des sites avec `perimetre=true`, nom, date de relevé et URL source.

## 2. Deux missions complètes (trois tours, mémoire R2, faits réels / hypothèses [H])

- Quimper (29232), **franchise**, budget foncier [H] 48 000 € : T2 décision 292320000G0304 → T3 29232000DK0105 ; bascule : fait nouveau : vente DVF 2025-01-15 (2025-320376) à 0.87 €/m² sur 46239 m², source DVF géolocalisées (DGFiP / data.gouv.fr) ; le foncier de 29232000DK0105 devient 46 971 € et tient ; faits réels 10, hypothèses 5 ; budget T3 3/10.
- Annecy (74010), **M&A**, budget foncier [H] 48 000 € : T2 décision 740100280A0270 → T3 740100280A0246 ; bascule : fait nouveau : vente DVF ? (?) à ? €/m² sur ? m², source DVF ; le foncier de 740100280A0246 devient 0 € et tient dans l’enveloppe [H] de 48 000 € ; faits réels 4, hypothèses 5 ; budget T3 3/10.

JSON complets : `captures/e81-dossier-quimper-franchise.json`, `captures/e81-dossier-annecy-mna.json`. Captures 390×844 : `captures/e81-mission-quimper-franchise-bascule-390.png`, `captures/e81-mission-annecy-mna-bascule-390.png`.
Le chat `/api/ai/chat` intercepte aussi ces dossiers (SSE testé : HTTP 200, « Décision d’investissement — Bayonne », faits réels et hypothèses présents).

## 3. Test 130 communes — graine neuve 20261226 + 30 DROM-COM

- Date : 2026-12-24T15:36:54.663Z ; tirage : geo.api.gouv.fr (34969 communes) ; 99 métropole + 1 Outre-mer sur 100 tirées (graine 20261226, mulberry32, Fisher-Yates) + 30 DROM-COM supplémentaires ; communes : 130 ; **échecs HTTP : 0** ; budget max **5/10** (moyenne 1.12, 0 dépassement) ; PPR lu 130/130 ; contraintes 90 communes.
- nbval par dimension (130) : {"commune": 130, "parcellaire": 118, "zonage": 130, "ppr": 130, "monuments": 117, "sites": 98, "verdicts": 116, "budget": 130} ; nbval moyen 7.45/8.
- 31 DROM-COM testés (1 tiré + 30 supplémentaires), 31/31 HTTP 200 : {"commune": 31, "parcellaire": 19, "zonage": 31, "ppr": 31, "monuments": 18, "sites": 0, "verdicts": 17, "budget": 31}. Sites DROM : 0/31, aucun périmètre publié/exploitable découvert sur data.gouv au 2026-12-24 (raison datée et rattachement écrits dans la réponse et dans `contraintes/index.json` `nonCouverts`) ; PPR DROM lu 31/31 ; parcelles 19/31 ; monuments 18/31.

Sorties : `captures/e81-130-communes.json`, `captures/e81-130-communes.md`.

## 4. Outre-mer

- PPR : packs présents pour les 12 codes DROM-COM (971 151, 972 207, 973 40, 974 94, 976 21, 978 5 emprises ; 975/977/984/986/987/988 pack ok à 0 emprise = source ne publie pas d’emprise, écrit tel quel).
- Sites classés/inscrits : aucune source régionale ou data.gouv exploitable trouvée le 2026-12-24 pour Guadeloupe, Martinique, Guyane, La Réunion, Mayotte et collectivités ; raison datée par territoire dans `contraintes/index.json` (`nonCouverts`), et la réponse de constructibilité porte le blocage daté avec rattachement dit (aucun périmètre ; contraintes lues au rayon 500 m des monuments et emprises PPR).

## 5. Publications (5) et raisons

1. `atlas-e81-sites-nationaux-20261224a` : servir une première fois les packs sites nationaux.
2. `atlas-e81-dossiers-generiques-sites-url-20261224b` : URL source des sites dans la réponse + premier déploiement du dossier générique (chat + investissement).
3. `atlas-e81-fix-metier-relance-sites-cache-20261224c` : conserver le métier pendant les relances et exposer les sites même quand le détail constructibilité est en cache R2.
4. `atlas-e81-cache-v6-date-releve-20261224d` : date de relevé de repli quand la source n’a pas de date ; essai de nouvelle clé cache (revenue à e80v5 ensuite pour garder le test 79 vert).
5. `atlas-e81-index-monuments-perf-20261224e` : index spatial des monuments (cellule 0,01°) pour éviter les 502 sur les grosses communes (Plouigneau 29199 : 3856 candidates × monuments).

## 6. Vérifications locales

- `npm run lint:atlas` OK ; `npm run build` OK ; tests 79+80 : 12/12 verts.
