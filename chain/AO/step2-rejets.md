# Maillon 2 — rejets et sources écartées (AO)

Compagnon de `chain/AO/step2-sources-validees.json`. Une entrée par source qui n'entre pas
dans `usable_for_dossier`, avec la raison mesurée et ce qu'il faudrait pour la lever.

Passe du **2026-12-08**, fenêtre `22:41:26Z` → `22:52:00Z`. Preuves brutes :
`chain/AO/raw/step2-channels.md`, `chain/AO/raw/step2-data.md`, `chain/AO/raw/step2-qa.md`.

## 1. Rejets au sens du contrat : aucun (`rejected[]` est vide)

Aucune source du maillon 1 ne porte une affirmation fausse ou inventée au point d'être
rejetée. Le compte est : **21 confirmées, 4 corrigées, 2 invérifiables, 0 rejetée**.
Taux de rejet = **0 %**, sous le seuil de 30 % qui déclencherait `REJECTED_STEP1`.
Aucune entreprise ne perd sa source : le GUE reste atteint et documenté.

Quatre enregistrements portent une **cause mal écrite**. Ils sont corrigés en place, pas
rejetés, parce que leur fait principal reste vrai :

| id | ce qui était écrit | ce qui est mesuré | effet |
|---|---|---|---|
| AO-S19 | `in.ine.gov.ao/api/… → 404` | l'hôte ne résout pas (000 DNS) | conclusion « pas d'API » inchangée |
| AO-S22 | hôte « dead » | DNS résout, aucun TCP, timeout deux fois : `unreached` | aucune source perdue : il n'y avait pas de donnée |
| AO-S27 | trois hôtes « 000 » traités comme un cas | un nom inexistant + deux noms vivants en HTTP, HTTPS en échec TLS | diagnostic corrigé |
| AO-S03 | chemin « alternatif » traité comme source | alias du même contrôleur, mêmes résultats | doublon retiré de l'usage |

## 2. Sources écartées de l'usage sans être rejetées (8)

### AO-S03 — alias de recherche
- **Raison** : 200, mais mêmes 12 résultats, mêmes 10 identifiants de page 1, mêmes 2 de
  page 2, même fiche de détail que AO-S02. Écart de taille constant (+287 octets).
- **Pour la lever** : rien à faire côté réseau. La lever signifierait que le site sépare
  réellement les deux chemins (contenus différents, jeux différents). Ce n'est pas le cas.
  Utiliser AO-S02.

### AO-S08 — SIGUE (espace connecté)
- **Raison** : 200, page « GUE - Login ». Aucun contenu public ; aucun compte créé (le
  contrat interdit de créer un compte).
- **Pour la lever** : un compte de dépôt officiel, ou une page publique décrivant le service.
  Hors périmètre du maillon 2.

### AO-S12 — JURISNET / Lexdata
- **Raison** : 200, mais page de connexion seule (3 142 octets). Paywall non franchi.
- **Pour la lever** : un abonnement. La conséquence est déjà couverte par AO-S11 : les
  II et III Séries ne sont pas libres. Citer AO-S11, pas AO-S12.

### AO-S20 — DSE (Directório das Sociedades e Empresas)
- **Raison** : DNS résout (85.88.153.159), aucun TCP 80 ni 443, timeout 25 s deux fois, puis
  20 s en http et https. **Une source non atteignable n'est pas une source validée.**
- **Pour la lever** : joindre l'hôte depuis un second réseau (Angola, ou un réseau avec une
  autre route), ou obtenir une capture officielle du service. Tant que ce n'est pas fait,
  aucun contenu, aucune licence, aucun volume ne peut être cité.

### AO-S21 — Imprensa Nacional E.P.
- **Raison** : DNS résout (196.29.207.101), ni 80 ni 443 ne répondent (12 s), timeout deux
  fois.
- **Pour la lever** : même chose — un second réseau. La fonction éditoriale est déjà couverte
  par AO-S11 (le DRON), qui répond.

### AO-S22 — ancien hôte gue.minjusdh.gov.ao
- **Raison** : DNS résout (105.174.37.245), aucun TCP 443, timeout deux fois. Le maillon 1
  écrivait « dead » : ce n'est pas prouvé. Corrigé en `unreached`.
- **Pour la lever** : un second réseau, ou une redirection officielle documentée. Aucune
  donnée d'entreprise n'y a été vue : rien à citer même si l'hôte revient.

### AO-S25 — OpenCorporates (Angola)
- **Raison** : 403 anti-robot, contenu et licence non lus. Agrégateur secondaire.
- **Pour la lever** : un accès autorisé par OpenCorporates (API ou accord écrit). Même avec
  accès, la source resterait secondaire et ne remplacerait pas le GUE.

### AO-S27 — hôtes alternatifs AGT
- **Raison** : aucun contenu de données. C'est un diagnostic d'hôtes, pas une source.
  `agt.gov.ao` n'existe pas ; `www.agt.minfin.gov.ao` et `portaldocontribuinte.minfin.gov.ao`
  existent et répondent en HTTP, mais leur HTTPS échoue (nom hors SAN ; chaîne de certificat
  incomplète). L'apex AO-S13 est la source retenue.
- **Pour la lever** : un certificat correct sur ces noms, ou une publication AGT qui les
  donne comme adresses officielles. Cela ne changerait pas la source de données : le GUE.

## 3. Points restés non testés (à ne pas lire comme des rejets)

| point | raison | ce qu'il faudrait |
|---|---|---|
| texte du PDF REMPE 2019 | aucun extracteur PDF sur la VM (`pdftotext` absent) | installer un extracteur, ou lire le PDF hors VM |
| texte du PDF du DR 2026/161 (C4) | même raison | même chose |
| C5 (entité « DNIRN ») | aucune source de l'entrée ne la couvre ; ajout interdit | une source officielle MINJUSDH qui nomme l'entité |
| statut réel de DSE, Imprensa Nacional, gue.minjusdh | un seul réseau | une seconde passe depuis un autre réseau |

## 4. Conséquence pour le maillon 3

Le maillon 3 reçoit **19 sources citables** (`usable_for_dossier`) et **8 écartées**. Il ne
doit citer aucune des huit. Il reste plafonné à l'état **catalogued** : la clé de contrôle du
NIF et de la matrícula n'est pas documentée, et aucune réutilisation en masse n'est accordée
par écrit.
