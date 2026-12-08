---
volume: 04
section: 10
section_titre: "Définir les interfaces et livrables"
pages_source: [71, 72]
pages_internes: "12-13"
statut: proposition
theme: "objets SC-DV-ER-MC-REL et cellules d'exploitation"
---

# 10 — Définir les interfaces et livrables

> Pages PDF 71 (fin) et 72 (début). Section annoncée page 12 au sommaire.

## PDF 71 (p. 12/18) — Chaîne principale et champs communs

**Ce que dit la page**

- Chemin principal : « SC -> DV -> ER -> MC -> REL ». « Une source qualifiée alimente une version de données ; une expérience utilise cette version ; elle produit éventuellement un ModelCandidate ; un ReleaseBundle associe les composants autorisés pour un service ».
- Champs communs Starnet portés par chaque objet : « project_id, owner_agent_id, version, statut, références de preuves, droits, pays, langue, dates, coût et prochaine revue ».
- Relations exigées : « un MC pointe vers son modèle de base, ses DV, ses ER et son rapport d'évaluation » ; « Une REL inclut aussi code, prompt, outils, schémas, index et configuration ».

**Chiffres, noms, définitions** : cinq objets (SC, DV, ER, MC, REL) ; onze champs communs ; trois sigles définis (ModelCandidate MC, ReleaseBundle REL, ExperimentRun ER).

**Décidé / proposé** : une chaîne unique de traçabilité, de la source au service.

**Ouvert** : le contenu exact des schémas n'est pas donné (non vérifié).

**Engagement créé** : chaque objet porte droits, pays, langue, dates, coût et prochaine revue.

## PDF 72 (p. 13/18) — Interfaces amont et aval, critères, cellules

**Ce que dit la page**

- Échanges : ATL-DISCOVERY transmet « des candidats de sources ou de modèles avec leurs SC » ; ATL-DATA livre « des données qualifiées » ; ATL-LAB fournit « hypothèses, simulateurs et résultats étiquetés » ; ATL-COCKPIT reçoit « capacités, limites et contrats de sortie ».
- ATL-GTM « pourrait demander une meilleure couverture d'un segment ; cette demande ne modifierait pas les résultats de validation ».
- Critères d'acceptation portant sur les entrées et sorties : « aucun DV sans manifeste ; aucun ER sans configuration reproductible ; aucun MC sans comparaison à une référence ; aucune REL sans contrôle des droits, test indépendant et procédure de restauration ».
- Une interface invalide place l'objet « en quarantaine avec un motif exploitable par l'équipe d'origine ».
- **Expériences du réseau indépendant d'exploitation** : « Le volume 06 définit STN-VENTURES et ses cellules VEN-XX, qui exploiteraient ATLAS pour créer des activités économiques distinctes de la vente de l'outil ».
- Données d'exploitation citées : « propositions acceptées ou refusées, livraisons, retours de produits, délais, coût d'acquisition, renouvellements et résultats financiers vérifiés » ; chaque observation est reliée à « une mission, une cellule, une date et une méthode de mesure ».
- Garde-fous : revenus et coûts réels distingués des budgets, simulations et prédictions ; « Une vente réalisée après une campagne ne prouverait pas à elle seule l'effet causal de cette campagne » ; les cellules transmettent aussi « échecs, abandons et périodes sans clients » ; « Les résultats des tests seraient gelés avant sélection des activités à développer ».
- Cloisonnement : la circulation vers ATL-ML passe « par SC et DV avec examen des droits ». Une cellule peut partager « un indicateur agrégé sans rendre disponibles les dossiers de ses clients, ses secrets d'accès ou ses conversations ». Le clonage d'une cellule copie « des procédures et composants approuvés, sans copier automatiquement données privées ou adaptateurs entraînés sur celles-ci ».
- Exemples synthétiques d'une nouvelle cellule : « resteraient identifiés et séparés des expériences réelles ».
- Anti-conflit d'intérêt : « STN-VENTURES pourrait demander une amélioration, ATL-LAB l'étudier et ATL-ML la comparer ; le résultat ne serait pas déclaré positif pour servir un objectif de chiffre d'affaires ». Les modèles partagés restent évalués « sur des cellules et périodes tenues à l'écart de leur développement ».

**Chiffres, noms, définitions** : quatre critères d'acceptation ; cinq programmes cités (ATL-DISCOVERY, ATL-DATA, ATL-LAB, ATL-COCKPIT, ATL-GTM) ; réseau STN-VENTURES, cellules VEN-XX (volume 06).

**Décidé / proposé** : critères d'acceptation opposables, quarantaine sur interface invalide, apprentissage inter-cellules sous permissions.

**Ouvert** : STN-VENTURES et VEN-XX sont définis au volume 06, hors de ce volume (non vérifié ici) ; aucun volume réel de cellules n'est donné.

**Engagement créé** : une demande commerciale ne modifie pas les résultats de validation.

**À retenir** : chaîne SC→DV→ER→MC→REL avec quatre critères d'acceptation ; cellules d'exploitation cloisonnées.
