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
