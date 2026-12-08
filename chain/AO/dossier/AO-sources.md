# Sources utilisées — dossier pays Angola

19 sources citables, transmises par le maillon 2 (`usable_for_dossier`). Une ligne par source.
`Test` = date et heure UTC du re-test du 2026-12-08. Aucune source hors de cette liste n'est
citée dans `AO-dossier.md`. Les URL sont celles du maillon 1, re-testées au maillon 2.

| id | URL | Ce qu'elle prouve | HTTP | Test | Limite d'usage |
|---|---|---|---|---|---|
| AO-S01 | https://gue.gov.ao | Le GUE est l'opérateur du registre, sous le MINJUSDH ; redirection vers `/portal/` | 200 | 2026-12-08T22:43:20Z | Portail, aucune donnée d'entreprise |
| AO-S02 | https://gue.gov.ao/portal/publicacao | Recherche publique par nom ou NIF sans compte : 12 fiches « SONANGOL », 1 pour `5410002725` | 200 | 2026-12-08T22:43:23Z | Le compteur est un nombre de fiches, jamais un volume |
| AO-S04 | https://gue.gov.ao/portal/publicacao/ver/9PIk4oVj | Acte réel : matrícula `15342-26/260330`, NIF `5410002725`, siège, objet, capital, conservateur ; extinction de la Conservatória de Luanda par le Decreto Executivo 734/25 du 2025-12-04 | 200 | 2026-12-08T22:43:26Z | Identifiant opaque, pas d'URL stable par entreprise |
| AO-S05 | https://gue.gov.ao/portal/termos-de-uso-e-politica-de-privacidade | Aucune licence de réutilisation ; « todos os direitos reservados » | 200 | 2026-12-08T22:43:30Z | Preuve d'absence de licence, pas d'autorisation |
| AO-S06 | https://gue.gov.ao/robots.txt | `Allow: /`, `ai-train=no`, `use=reference`, robots d'IA en `Disallow` | 200 | 2026-12-08T22:43:32Z | Règle technique, pas une licence |
| AO-S07 | https://gue.gov.ao/portal/estatistica | Page de statistiques servie, sans chiffre lisible : volume inconnu | 200 | 2026-12-08T22:43:33Z | Interdit d'en tirer un volume |
| AO-S09 | https://www.minjusdh.gov.ao | Ministère de tutelle du GUE ; lien et logo GUE présents | 200 | 2026-12-08T22:43:37Z | Aucune donnée d'entreprise |
| AO-S10 | https://siac.gov.ao/servico/registo-comercial | Procédure et documents du registre commercial | 200 | 2026-12-08T22:43:40Z | Aucune recherche d'entreprise |
| AO-S11 | https://diariodarepublica.gov.ao/ | I Série en PDF gratuit ; II et III Séries chez un service payant | 200 | 2026-12-08T22:43:42Z | PDF non lu ; licence non établie |
| AO-S13 | https://agt.minfin.gov.ao | L'AGT émet le NIF ; consultation NIF en « Em Manutenção » | 200 | 2026-12-08T22:43:44Z | Aucun NIF validé par l'émetteur |
| AO-S14 | https://www.ine.gov.ao | Statistiques agrégées seulement ; droits réservés | 200 | 2026-12-08T22:43:45Z | Aucune donnée par entreprise |
| AO-S15 | https://www.ine.gov.ao/publicacoes/detalhes/MTEyNzk%3D | Existence de la publication REMPE 2019 (PDF 3 118 784 o) | 200 | 2026-12-08T22:43:47Z | PDF non parsé : aucun chiffre |
| AO-S16 | https://andine.ine.gov.ao/nada/index.php/catalog/4 | Fiche FUE 2012 (2009-2012) : 75 733 observations, 33 variables ; exports JSON et DDI | 200 | 2026-12-08T22:43:51Z | Mesure historique ; microdonnées non redistribuables |
| AO-S17 | https://andine.ine.gov.ao/nada/index.php/catalog/4/get-microdata | Conditions : ni redistribution ni vente sans accord écrit | 200 | 2026-12-08T22:43:55Z | Interdit l'ingestion en masse |
| AO-S18 | https://dados.gov.ao | Preuve d'absence : aucun portail national open data ne résout | 000 | 2026-12-08T22:43:59Z | Constat d'absence uniquement |
| AO-S19 | https://api.gue.gov.ao | Preuve d'absence : aucune API publique du registre | 000 | 2026-12-08T22:44:00Z | Constat d'absence uniquement |
| AO-S23 | https://irn.gov.ao | Preuve d'absence : aucun hôte `irn.gov.ao` | 000 | 2026-12-08T22:46:31Z | Constat d'absence uniquement |
| AO-S24 | https://lex.ao | Textes consolidés gratuits : Decreto Presidencial 245/21 (NIF), Lei 11/15 du 17 juin 2015 | 200 | 2026-12-08T22:46:32Z | Aucune licence publiée |
| AO-S26 | http://test-african-data.survey.okfn.org/entry/ao/companies.html | Évaluation tierce : « not openly licensed » = non, « up-to-date » = oui | 200 | 2026-12-08T22:46:32Z | Contexte seulement, jamais preuve |

## Sources écartées (non citées comme preuve)

| id | Raison |
|---|---|
| AO-S03 | alias du même contrôleur que AO-S02, mêmes fiches |
| AO-S08 | mur de connexion SIGUE, aucun contenu public |
| AO-S12 | paywall JURISNET, page de connexion seule |
| AO-S20 | DSE : DNS résout, aucun TCP 80/443, délai d'attente — non atteinte |
| AO-S21 | Imprensa Nacional : DNS résout, aucun TCP — non atteinte |
| AO-S22 | ancien hôte GUE : aucun TCP, aucun contenu — « unreached » |
| AO-S25 | OpenCorporates : 403, contenu non lu |
| AO-S27 | diagnostic d'hôtes AGT, pas une source |

Aucun chiffre de contrôle NIF ni matrícula n'est publié dans ce dossier : aucune source ne le
documente.
