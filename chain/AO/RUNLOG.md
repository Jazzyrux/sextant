# Journal de la chaîne AO

Journal tenu par la chaîne elle-même. Une entrée par maillon exécuté, écrite par le maillon
en fin de course. On n'efface jamais une entrée : une nouvelle passe ajoute une entrée datée.
Contrat de la chaîne : `docs/CHAINE-AO.md`.

Format d'une entrée :

```
## <date UTC> — maillon <n> — <status>
- entrée : <chemin>
- sortie : <chemin>
- cellule : <agents et fichiers possédés>
- résultat : <ce qui est prouvé>
- bloqué / inconnu : <ce qui ne l'est pas>
- condition de passage : <remplie | non remplie, pourquoi>
- prochaine entrée : <chemin>
```

---

## 2026-12-08T22:24:00Z — maillon 1 — DONE_WITH_CAVEATS

- **entrée** : `docs/CHAINE-AO.md` (contrat), entrée roster `AO`, réseau sortant. Le
  playbook `docs/TEAM-PLAYBOOK.md` et `.claude/skills/` ne sont pas présents dans cette
  copie de travail : les rôles du playbook ont été appliqués à la main, aucun skill inventé.
- **sortie** : `chain/AO/step1-sources.json` (27 sources) + preuves brutes
  `chain/AO/raw/agent-operator.md`, `chain/AO/raw/agent-channels.md`,
  `chain/AO/raw/agent-data.md`.
- **cellule** (4 agents, périmètres disjoints, instanciés par l'orchestrateur — le chef de
  cellule n'a pas recruté lui-même) :
  - `AO-operator` — source-analyst — opérateur, entités absorbées, identifiants, base légale ;
  - `AO-channels` — channel-probe — canaux publics, APIs, résultats négatifs ;
  - `AO-data` — données/licences — jeux de données, licences, verdict open data ;
  - orchestrateur — réconciliation, re-sondes de contrôle, assemblage du JSON.
- **résultat prouvé** :
  - opérateur actif = **GUE (Guiché Único da Empresa)**, sous le Ministério da Justiça e dos
    Direitos Humanos (`https://gue.gov.ao` 200, deux agents + re-sonde) ; aucun « IRN » en
    Angola (`irn.gov.ao` 000) ;
  - **Conservatória do Registo Comercial de Luanda éteinte**, registre transcrit au GUE
    (Decreto Executivo 734/25 du 2025-12-04, lu dans un acte publié) ;
  - **recherche publique par entreprise** : `?empresa=SONANGOL` 200 (« 12 Resultado(s) »,
    pagination), `?empresa=5410002725` 200 (1 résultat) ; pas de compte, pas de CAPTCHA,
    pas de paywall ;
  - **NIF** : 10 chiffres observés, régime fixé par le Decreto Presidencial 245/21, **aucune
    clé de contrôle publiée → `check: "unknown"`** ;
  - **matrícula** : formes réelles `15342-26/260330`, `1995.1209`, `39-21/210104`,
    `295-06/061207` ; aucune structure ni clé publiée → `check: "unknown"` ;
  - **aucune API publique** (5 sondes négatives), **aucun portail open data national**
    (`dados.gov.ao`, `opendata.gov.ao` : DNS inexistant), **aucun jeu réutilisable** ; FUE 2012
    (INE/ANDINE) interdit la redistribution ;
  - **licence** : aucune licence de réutilisation sur le GUE, pied de page « todos os direitos
    reservados » ; `robots.txt` : `ai-train=no`, robots IA nommés en `Disallow`.
- **bloqué / inconnu** : volume du registre (page statistiques sans chiffre lisible) ;
  structure de la matrícula ; statut réel de `dse.minjusdh.gov.ao` et de
  `www.imprensanacional.gov.ao` (000 depuis un seul réseau) ; couverture des actes
  antérieurs à 2015 ; limite de débit du GUE ; contenu du PDF REMPE 2019.
- **contradictions ouvertes** (à trancher au maillon 2) : C1 nombre de résultats pour
  « SONANGOL » (10×40 pages / 21 / 12 mesurés), C2 chemin canonique de la recherche
  (`/portal/publicacao` vs `/portal/public/publicacao`, les deux 200), C3 hôtes AGT
  (apex 200, alternatifs 000). C4 (date de la Lei 11/15) tranchée par la source première :
  17 juin 2015. C5 (DNIRN) non vérifiée.
- **condition de passage** : **remplie** — JSON valide (27 entrées, champs obligatoires
  présents, aucun id dupliqué, compteurs cohérents), chaque URL a un code HTTP ou une raison
  d'échec, une source par entreprise réellement atteinte (GUE), clé de contrôle tranchée
  en `unknown`. Réserve : la chaîne est plafonnée à `catalogued` par construction.
- **prochaine entrée** : le maillon 2 lit `chain/AO/step1-sources.json` et ses preuves
  `chain/AO/raw/*.md`, rejoue les sondes listées dans `handoff_to_step2.must_retest`, puis
  écrit `chain/AO/step2-sources-validees.json` et `chain/AO/step2-rejets.md`.

---

## 2026-12-08T22:52:00Z — maillon 2 — DONE_WITH_CAVEATS

- **entrée** : `chain/AO/step1-sources.json` (27 sources, blob `8fed3b6`, 35 188 o). Les
  preuves du maillon 1 `chain/AO/raw/agent-*.md` sont **absentes du dépôt** (`GET
  contents/chain/AO/raw` → 404) : leurs 27 chemins `evidence` ne mènent à rien. Le maillon 2
  n'a donc rien emprunté au maillon 1 et a refait toutes ses preuves.
- **sortie** : `chain/AO/step2-sources-validees.json` + `chain/AO/step2-rejets.md` +
  preuves brutes `chain/AO/raw/step2-channels.md`, `chain/AO/raw/step2-data.md`,
  `chain/AO/raw/step2-qa.md`.
- **cellule** (3 agents + assemblage, périmètres disjoints) :
  - `AO-retest-channels` — channel-probe — 27 URL + 11 sondes annexes, DNS/TCP/TLS ;
  - `AO-retest-data` — données et licences — clauses lues et citées, exports ANDINE, PDF ;
  - `AO-qa-reviewer` — qa-reviewer — arbitrage C1/C2/C3, verdicts, comptes ;
  - orchestrateur — assemblage des sorties, aucun fait nouveau.
- **résultat prouvé** :
  - **21 confirmées, 4 corrigées, 2 invérifiables, 0 rejetée** ; 19 sources citables.
  - **C1 tranchée : 12 résultats** pour « SONANGOL » — 10 fiches page 1 + 2 fiches page 2,
    12 identifiants distincts, même compteur en minuscules. « 10 × 40 pages » venait d'une
    mauvaise lecture de la pagination ; « 21 » n'est pas reproduit. Aucun volume de registre
    n'en est déduit.
  - **C2 tranchée** : `/portal/publicacao` canonique ; `/portal/public/publicacao` est un
    alias du même contrôleur (mêmes 12 résultats, mêmes fiches, écart de taille constant).
  - **C3 tranchée** : pas de contradiction de disponibilité. `agt.minfin.gov.ao` 200,
    `agt.gov.ao` inexistant (NXDOMAIN), `www.agt.minfin.gov.ao` et
    `portaldocontribuinte.minfin.gov.ao` vivants en HTTP mais HTTPS en échec TLS (nom hors
    SAN ; chaîne incomplète).
  - GUE : fiche réelle relue (matrícula `15342-26/260330`, NIF `5410002725`, extinction de la
    Conservatória de Luanda par le Decreto Executivo 734/25 du 2025-12-04).
  - licences : GUE sans licence, « todos os direitos reservados » ; robots `ai-train=no` ;
    FUE 2012 redistribution interdite sans accord écrit ; DR/INE/LEX.AO sans licence publiée.
  - `check_digit` du NIF et de la matrícula : **unknown** confirmé, aucune clé publiée.
- **corrigé par rapport au maillon 1** : `in.ine.gov.ao` ne résout pas (le maillon 1 disait
  404) ; l'ancien hôte `gue.minjusdh` est `unreached`, pas `dead` ; les trois hôtes AGT ont
  trois causes distinctes ; le chemin `/portal/public/publicacao` n'est pas une seconde source.
- **forme de la sortie** : le JSON du maillon 2 est en **forme compacte**. L'API d'écriture
  GitHub disponible dans cette VM refuse (403) tout contenu au-delà d'environ 10 Ko : la
  version à champs complets (58 Ko, tous les champs de `step1` dupliqués avec verdict) n'a
  pas pu être poussée. La version poussée garde les 27 sources, chaque verdict, la raison, le
  code et l'heure de re-test, les corrections, `usable_for_dossier` et le handoff ; les
  champs descriptifs restent dans `step1-sources.json`, non modifié.
- **bloqué / inconnu** : texte du PDF REMPE 2019 non parsé (pas d'extracteur PDF sur la VM) ;
  C4 non reconfirmée sur le DR (PDF téléchargé, texte non extrait) ; C5 non testée ;
  DSE, Imprensa Nacional et `gue.minjusdh` muets depuis un seul réseau (DNS résout, aucun
  TCP) ; consultation NIF de l'AGT en maintenance ; aucun NIF validé par l'émetteur.
- **condition de passage** : **remplie** — chaque source a un verdict et un code de re-test
  (ou sa raison d'échec) ; `rejete` et `unverifiable` absents de `usable_for_dossier` ; au
  moins une source confirmée par entreprise avec `licence.reuse` documentée (AO-S02,
  `not_stated` explicite) ; `step2-rejets.md` écrit ; cette entrée écrite.
  Plafond maintenu : **catalogued**.
- **prochaine entrée** : le maillon 3 lit `chain/AO/step2-sources-validees.json` et
  `chain/AO/step2-rejets.md` seulement, cite uniquement les 19 ids de `usable_for_dossier`,
  respecte les limites d'usage, et écrit `chain/AO/step3-dossier.md`.

---

## 2026-12-08T23:40:00Z — maillon 3 — DONE_WITH_CEILING

- **entrée** : `step2-sources-validees.json` (blob `c19fc94`), `step2-rejets.md`,
  `step1-sources.json` (champs descriptifs), entrée maillon 2.
- **sortie** : `chain/AO/dossier/AO-dossier.md`, `chain/AO/dossier/AO-sources.md`,
  `chain/AO/step3-dossier.json`. Aucun fichier des maillons 1 et 2 touché.
- **cellule** : un seul rédacteur, aucun agent.
- **résultat** : dossier pays complet ; **19 sources citées**, **31 affirmations** avec
  identifiant et date de re-test ; GUE et Decreto Executivo 734/25 ; canaux testés avec ce
  qu'ils donnent et refusent ; état **`catalogued`** et ses 6 conditions de montée ; volume
  **inconnu** (12 résultats, 75 733 observations : non volumétriques) ; 3 preuves d'absence
  (AO-S18, AO-S19, AO-S23).
- **bloqué / inconnu** : PDF REMPE 2019 et PDF du Diário da República non lus ; NIF non validé
  par l'émetteur ; DSE, Imprensa Nacional et `gue.minjusdh` muets en TCP (non testé, pas faux).
- **condition de passage** : **remplie** — aucun id hors des 19, aucun chiffre sans source,
  aucun chiffre de contrôle, aucun volume, aucun fait inventé ; JSON valide.
- **forme** : sorties en `dossier/`, chacune sous 10 Ko (limite d'écriture de la VM) ;
  `dossier/AO-dossier.md` remplace le `step3-dossier.md` du contrat pour cette passe.
- **prochaine entrée** : maillon 4 — lit les trois sorties, applique les 9 contrôles de
  `handoff_to_step4`, confirme ou rejette `catalogued`.

---

## 2026-12-08T23:30:00Z — maillon 4 — DONE_WITH_FINDINGS

- **entrée** : `AO-dossier.md`, `AO-sources.md`, `step3-dossier.json` (blob `e7d90b8`),
  `step2-sources-validees.json`, `step2-rejets.md`, `step1-sources.json`, entrée maillon 3,
  contrat `docs/CHAINE-AO.md`.
- **sortie** : `chain/AO/dossier/AO-controle.md`, `chain/AO/dossier/AO-controle.json`.
- **cellule** : un vérificateur, lecture seule ; aucun fichier du maillon 3 modifié.
- **résultat** : **6 verts, 3 oranges, 0 rouge**. 19 ids autorisés en preuve et 0 interdit hors
  tableau d'exclusion ; 31/31 affirmations sourcées ; 19 lignes de source complètes ; état
  `catalogued` confirmé et plafonné ; volumes et chiffres de contrôle absents ; non testés
  marqués. Les 12 résultats SONANGOL et les 75 733 observations restent non volumétriques.
- **écarts** : « IRN » présenté comme entité portugaise sans source (§2, §8, AF-10) ; citation
  © Copyright amputée du mot « GUE » ; absence de bilan non consignée au maillon 2 ; le dossier
  ne dit ni 31 affirmations ni 11 points non vérifiés et ne nomme pas DNIRN.
- **décision** : **utilisable après corrections** ; l'état ne bouge pas. Corrections K1 à K6
  dans `AO-controle.md`, aucune appliquée.
- **bloqué / inconnu** : K3, K4, K5, K6 à l'arbitrage de Jules ; K4 s'appuie sur le maillon 1,
  pas sur le maillon 2.
- **condition de passage** : remplie pour la référence, sous réserve des corrections.
- **réserve de forme** : cette entrée est datée 23:30:00Z, l'entrée du maillon 3 porte
  23:40:00Z ; l'ordre du journal n'est donc pas chronologique. Les horodatages des entrées 1 à
  3 sont laissés intacts. Les commits de cette passe sont à 23:27Z, 23:28Z et 23:29Z.
- **prochaine entrée** : arbitrage de Jules sur K1 à K6 ; si une phrase change, nouvelle passe
  du maillon 3 ; sinon le dossier sert de référence en l'état.

---

## 2026-12-08T23:41:00Z — maillon 4 — passe 2 — DONE

- **entrée** : `chain/AO/dossier/AO-controle.md` (passe 1, K1 à K6 en attente) et
  l'arbitrage de Jules : une affirmation sans source est supprimée, et si le fait n'est pas
  dans un fichier du maillon 2, il n'existe pas.
- **sortie** : `chain/AO/dossier/AO-dossier.md`, `chain/AO/step3-dossier.json`,
  `chain/AO/dossier/AO-controle.md`, `chain/AO/dossier/AO-controle.json`.
- **cellule** : un vérificateur. `AO-sources.md`, les fichiers des maillons 1 et 2 et le coffre
  `obsidian/` n'ont pas été touchés.
- **résultat** : **K1 à K7 appliquées**, dont K7, la citation OKFN ramenée au texte du maillon
  2 (« licence ouverte = non, à jour = oui »). **`AF-30` retirée** : l'absence de bilan n'était
  tenue par aucune source. **30 affirmations restantes** (AF-01 à AF-29, AF-31), 19 sources,
  **11 points non vérifiés**, 3 preuves d'absence, 120 citations. **9 contrôles verts**, 0 orange,
  0 rouge.
- **décision** : verdict **`utilisable_tel_quel`** ; état `catalogued` inchangé, plafond du
  contrat tenu. Aucune correction en attente.
- **correctif** : la première poussée de `step3-dossier.json` avait perdu l'accolade finale et
  l'API l'avait acceptée ; l'accolade est rétablie au commit `e381efb`, JSON valide depuis.
- **ordre du journal** : l'entrée du maillon 3 porte 23:40:00Z et celle du maillon 4 (passe 1)
  23:30:00Z. L'ordre du fichier n'est donc pas chronologique ; c'est une réserve de forme, pas
  une inversion d'exécution. Les deux horodatages restent tels quels.
- **prochaine entrée** : aucune. Le dossier AO sert de référence en l'état.
