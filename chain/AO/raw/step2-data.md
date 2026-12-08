# Preuve brute — agent `AO-retest-data` (maillon 2)

Rôle : re-testeur indépendant, données et licences. Périmètre : lire la page de licence de
chaque source qui en a une, citer la clause, vérifier les affirmations factuelles sur les
jeux de données et les identifiants. Fichier possédé : celui-ci. Fenêtre :
`2026-12-08T22:43:20Z` → `2026-12-08T22:50:53Z`.

Règle appliquée : une absence de licence n'est pas une licence. Un texte lu est cité entre
guillemets ; un texte non atteint est écrit « non testé ».

## 1. GUE — conditions d'utilisation (AO-S05)

`https://gue.gov.ao/portal/termos-de-uso-e-politica-de-privacidade` → 200, 62 364 o,
2026-12-08T22:43:30Z. 303 lignes de texte après nettoyage.

Recherche des clauses de réutilisation (`reservad`, `copyright`, `reprodu`, `reutiliz`,
`comercial`, `propriedade intelectual`) : aucune clause n'accorde un droit de réutilisation.
Les seules occurrences pertinentes sont :

- « No momento em que acesse e utiliza este site e todo o seu conteúdo está a … » (début des
  termes, aucune cession de droits) ;
- « iii. O Usuário compromete-se a fazer uso adequado dos conteúdos e da informação »
  (obligation de l'utilisateur, pas une licence) ;
- pied de page : « Copyright 2026 | GUE - Ministério da Justiça e dos Direitos Humanos |
  **Todos os direitos reservados.** »

Conclusion mesurée : `licence.reuse = not_stated` est exact — il n'y a ni licence ouverte ni
interdiction explicite de citer. Conséquence pratique : consultation et citation ponctuelle
avec provenance, **aucune ingestion en masse**.

## 2. GUE — robots.txt (AO-S06)

`https://gue.gov.ao/robots.txt` → 200, 2 676 o, 2026-12-08T22:43:32Z. Contenu exact :

```
User-agent: *
Content-Signal: search=yes,ai-train=no,use=reference
Allow: /
```

puis une liste de robots nommés en `Disallow: /` (Amazonbot, Applebot-Extended, Bytespider,
CCBot, ClaudeBot, Diffbot, Google-Extended, GPTBot, omgili, anthropic-ai, Claude-Web,
cohere-ai, MistralAI-Training, meta-externalagent, GoogleOther, Baiduspider, PetalBot,
AwarioSmartBot, AwarioRssBot, Google-CloudVertexBot, QualifiedBot, Cotoyogi, ICC-Crawler,
atlassian-bot, FishBot, BorderxBot, NavuBot, SemrushBot-SWA, WARDBot, magpie-crawler,
KimiBot, CitibotSiteCrawler).

Le fichier se déclare « express reservations of rights under Article 4 of the EU Directive
2019/790 ». Conséquence : indexation de référence tolérée (`search=yes`), entraînement IA
interdit (`ai-train=no`), pas de collecte sous identité de robot IA.

## 3. INE / ANDINE — conditions des microdonnées FUE 2012 (AO-S17)

`https://andine.ine.gov.ao/nada/index.php/catalog/4/get-microdata` → 200, 15 701 o,
2026-12-08T22:43:55Z. Clause citée mot pour mot :

> « The data and other materials provided by the National Data Archive will not be
> redistributed or sold to other individuals, institutions, or organizations without the
> written agreement of the National Data Archive. »

Suivent : usage statistique et scientifique seulement ; pas de ré-identification ; pas
d'appariement de jeux ; citation obligatoire ; copie électronique des publications à envoyer
à l'archive ; pied de page « National Data Archive, All Rights Reserved ».

`licence.reuse = forbidden` est exact. Aucune ingestion dans un entrepôt redistribué.

## 4. ANDINE — exports de métadonnées (AO-S16)

`https://andine.ine.gov.ao/nada/index.php/catalog/4` → 200, 34 909 o, 2026-12-08T22:43:51Z.
Les liens d'export réellement présents dans la page sont :

```
https://andine.ine.gov.ao/nada/index.php/metadata/export/4/json
https://andine.ine.gov.ao/nada/index.php/metadata/export/4/ddi
```

Mesures réelles :

| export | code | octets | type | heure UTC |
|---|---|---|---|---|
| JSON | 200 | 5 514 | application/json | 2026-12-08T22:50:44Z |
| DDI/XML | 200 | 234 218 | application/octet-stream | 2026-12-08T22:50:47Z |

Contenu JSON lu : `idno = "AGO-INE-FUE-2012"`, `title = "Ficheiro de Unidades Empresariais
(FUE) 2012"`, `nation = Angola`. Le DDI contient **33** éléments `<var ID=…>` et la valeur
`75733` (nombre d'observations). Les deux chiffres du maillon 1 (75 733 observations,
33 variables) sont donc confirmés sur la source première.

Note : les chemins `/catalog/4/export/json` et `/catalog/4/export/ddi` répondent 404 ; ce ne
sont pas les liens de la page. Seuls les chemins `/metadata/export/4/…` sont valides.

## 5. INE — portail et publication REMPE 2019 (AO-S14, AO-S15)

- `https://www.ine.gov.ao` → 200, 151 080 o, 22:43:45Z. Pied de page : « Copyright 2021 -
  Todos os direitos reservados ». Aucune licence de réutilisation. Aucune donnée par entreprise.
- `https://www.ine.gov.ao/publicacoes/detalhes/MTEyNzk%3D` → 200, 91 813 o, 22:43:47Z. Page de
  la publication REMPE 2019 (février 2023). Le PDF lié
  (`/Arquivos/arquivosCarregados//Carregados/Publicacao_638132037298131967.pdf`) répond
  200, 3 118 784 o, application/pdf, 22:50:51Z.
  **Texte du PDF : non testé.** `pdftotext` n'est pas installé sur cette VM et aucun
  extracteur PDF n'est disponible hors ligne. La page prouve l'existence de la publication,
  pas un chiffre. Aucun chiffre n'est repris.

## 6. Diário da República (AO-S11)

`https://diariodarepublica.gov.ao/` → 200, 32 721 o, 22:43:42Z. La page dit : « a I Série do
Diário da República, em PDF, de acesso gratuito » et « Todos os acessos e descarregamentos são
registados para efeitos de auditoria ». Pied de page : « © 2026 Imprensa Nacional - E.P. ·
Portal do Diário da República Online – DRON ». Aucune licence de réutilisation → `unknown`.

PDF réellement téléchargé : `/dr/i-serie/2026/161/pdf` → 200, 1 410 609 o, application/pdf,
22:50:53Z. La taille est identique à celle du maillon 1 (1 410 609 o).

## 7. JURISNET / Lexdata (AO-S12)

`https://in.lexdata.co.ao/` → 200, 3 142 o, 22:43:43Z. Texte complet de la page :
« JURISNET | Dashboard | Email | Palavra-chave | Esqueceu-se dos dados de acesso? | Entrar ».
Mur de connexion. Aucun contenu, aucune licence lue. `paywall` confirmé, pas franchi.

## 8. LEX.AO (AO-S24)

`https://lex.ao` → 200, 28 088 o, 22:46:32Z. Page d'accueil : « Acesso Fácil e Gratuito ao
Direito Angolano », « Acesso livre sem custos », « 2026 © ». Aucun lien de licence ou de
termes trouvé dans la page (`href` filtrés sur `termo|licen|11-15|lei-11` : zéro résultat).
`licence.reuse = unknown` reste exact : gratuité d'accès ≠ droit de réutilisation.

## 9. OKFN (AO-S26)

`http://test-african-data.survey.okfn.org/entry/ao/companies.html` → 200, 19 748 o, 22:46:32Z.
La page est le questionnaire d'enquête rendu en HTML ; les réponses sont portées par les
classes CSS des éléments `<li>`. Mesures lues dans le balisage :

- `It's publicly available` — élément de réponse ;
- `It's not openly licenced` — `<li class="no" …>` → réponse **No** à « licence ouverte » ;
- `Is the data up-to-date?` — `<li class="yes" …>` → réponse **Yes**.

Les trois affirmations du maillon 1 (consultable, non ouvert, à jour) sont donc bien dans la
page. Mais c'est une **évaluation tierce** : elle ne prouve rien sur le registre lui-même.
Utilisable comme contexte, jamais comme preuve d'un fait d'entreprise.

## 10. OpenCorporates (AO-S25)

`https://opencorporates.com/companies/ao` → 403, 4 753 o, 22:46:32Z. Mur anti-robot.
Contenu et licence : non lus. Non utilisable comme preuve.

## 11. Identifiants — ce que les pages atteintes montrent

- Fiche AO-S04 (`/portal/publicacao/ver/9PIk4oVj`, 200, 74 619 o, 22:43:26Z) :
  « Matrícula : **15342-26/260330** », « Firma : SONANGOL EXPLORAÇÃO & PRODUÇÃO, SA »,
  « NIF : **5410002725** », siège « Luanda, na Rua 1º Congresso do M.P.L.A, nºs 6 a 16 »,
  capital « NKZ.30.000.000.00 ».
  La même fiche porte : « TRANSCRIÇÃO DA SOCIEDADE … MATRICULADA SOB O Nº **1995.1209** :
  POR EXTINÇÃO DA CONSERVATÓRIA DO REGISTO COMERCIAL DE LUANDA, CONFORME DECRETO EXECUTIVO
  Nº **734/25, DE 04 DE DEZEMBRO** » et « INÍCIO DA TRANSCRIÇÃO ».
  Deux formes de matrícula coexistent donc sur une seule fiche (15342-26/260330 et 1995.1209) :
  la nouvelle inscription et l'ancienne, reprise lors de la transcription. Le maillon 1 avait
  raison de ne pas déduire de structure.
- La fiche contient aussi, dans le même document, « Lei n.º 11/15, de **17 de Fevereiro** »
  puis « Lei n.º 11/15, de **17 de Junho** ». Les deux dates coexistent à l'intérieur de la
  page de détail. C'est la source de la contradiction C4 du maillon 1 ; elle n'est pas
  tranchée ici (voir `step2-qa.md`).
- Aucune clé de contrôle n'est publiée pour le NIF ni pour la matrícula sur les pages lues.
  `check_digit = unknown` est confirmé, pas déduit d'un site tiers.

## 12. Ce qui n'a pas pu être testé

| élément | raison |
|---|---|
| texte du PDF REMPE 2019 | aucun extracteur PDF disponible sur la VM (`pdftotext` absent) |
| texte du PDF du Diário da República 2026/161 | même raison ; seule la taille a été mesurée |
| licence de LEX.AO | aucune page de termes ou de licence liée depuis l'accueil |
| contenu d'OpenCorporates | 403 anti-robot, non contourné |
| contenu de DSE, Imprensa Nacional, gue.minjusdh | aucun TCP depuis ce réseau (voir `step2-channels.md`) |
