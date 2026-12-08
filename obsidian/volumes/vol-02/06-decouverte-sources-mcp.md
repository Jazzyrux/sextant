---
volume: 02
section: 6
titre: "Découverte proactive des sources et MCP"
pages_source: [12, 13]
pages_pdf: "31, 32"
statut: proposition
theme: "Radar des lacunes, MCP, machine d'états, tests de confiance, score et cadence"
---

# 6 — Découverte proactive des sources et MCP

Pages 12 (à partir du titre « 6 Découverte proactive des sources et MCP ») et 13.

## Page 12 (PDF 31) — radar des lacunes, MCP, premiers états

**Idée.** La découverte ne cherche pas des connecteurs en général : elle cherche la capacité qui comble une lacune mesurée. La page définit le registre des lacunes, le rôle du protocole MCP et les trois premiers états d'un candidat.

**Chiffres et noms.** Cinq types de lacunes : « absence de prix, couverture faible, données trop anciennes, action non disponible, dépendance fragile ». Deux fiches liées par source : SourceCard et ConnectorCard. Références [1] et [2]. Dates : consultation le « 25 novembre 2026 », spécification MCP du « 28 juillet 2026 ».

**Définitions.**
- Registre des lacunes : « ATL-DISCOVERY maintient un registre des questions auxquelles ATLAS répond mal ». « Chaque lacune porte une mission concernée et un coût estimé de l'incertitude. » La veille cherche « prioritairement une capacité qui résout une lacune, puis les améliorations générales susceptibles de réduire coût, latence ou risque ».
- MCP : « Le protocole MCP standardise la connexion entre applications, clients et serveurs exposant contexte et outils. » La page officielle « latest » consultée le 25 novembre 2026 « redirige vers la spécification du 28 juillet 2026 ». Limite : « le nom MCP ne garantit ni qualité de données ni adéquation fonctionnelle ».
- Registre MCP : il « fournit des métadonnées et des informations de distribution » et est « encore présenté comme étant en preview lors de la consultation ». La vérification d'un espace de noms atteste son contrôle ; « la documentation confie l'analyse de sécurité du code à d'autres composantes de l'écosystème ». ATLAS l'utilise « comme une source de candidats, avec son propre catalogue qualifié en aval ».
- Deux fiches reliées : « Une source de données et son connecteur possèdent deux fiches reliées : on peut remplacer l'un sans changer l'autre. »

**Décidé.** Le radar est orienté par les lacunes, pas par les nouveautés. ATLAS doit « retenir une version compatible et tester ses migrations ». « Une API directe peut être préférable à un MCP qui n'ajoute qu'une traduction fragile. » La veille inclut « portails officiels de données, catalogues STAC, interfaces OGC, notes de versions et programmes partenaires ».

**Ouvert.** La version MCP à retenir n'est pas choisie. Le coût de l'incertitude n'a pas de méthode de calcul dans la page.

**Engagement.** Chaque candidat doit être rattaché à une lacune et à une mission. Aucune intégration MCP n'est présumée sûre ou utile du seul fait de son nom.

Machine d'états (6.2), premiers états :
- **Découvert** : le scout enregistre « l'URL officielle, l'éditeur revendiqué, la date, la capacité annoncée et la lacune ciblée ». Il distingue « un service documenté, un dépôt de démonstration et une promesse commerciale ». « Une simple mention ne justifie pas l'exécution de code. »
- **Qualifié** : la fiche identifie « le fournisseur, les conditions d'utilisation, les opérations disponibles, l'authentification, la licence du code et celle des données ». Elle compare « une solution existante et une option sans intégration ». « Une inconnue bloquante produit une demande d'information, pas une hypothèse favorable silencieuse. »
- **Bac à sable** : données synthétiques, comptes de test, sortie réseau limitée. Tests sur « schémas, pagination, erreurs, quotas, reprise, révocation et coût ». Un outil d'écriture est testé séparément, « avec cible sans conséquence réelle ». « Les permissions effectives sont observées ; une annotation « lecture seule » n'est pas acceptée comme preuve suffisante. »

## Page 13 (PDF 32) — pilote, production, retrait, confiance, score

**Idée.** La page termine la machine d'états, sépare lecture et action, et donne le score et la cadence du backlog de découverte.

**Chiffres et noms.** Cinq états au total : Découvert, Qualifié, Bac à sable, Pilote, Production, puis « Déprécié puis retiré ». Score : « cinq notes de zéro à cinq » pondérées « utilité mission pondérée à 30 %, couverture supplémentaire à 20 %, qualité vérifiable à 20 %, maintenabilité à 15 % et économie totale à 15 % ». Cadence : collecte « quotidienne », tri « hebdomadaire », qualification approfondie « toutes les deux semaines », revue des dépendances « mensuelle ». Référence [3].

**Définitions.**
- **Pilote** : « L'intégration sert une mission limitée, un groupe défini et une enveloppe explicite. Un résultat ancien ou manquant est correctement présenté. » La comparaison avec la situation précédente mesure « utilité, coût et interventions humaines ». « Le pilote ne s'étend pas de lui-même lorsqu'un agent détecte davantage de prospects. »
- **Production** : « Le candidat possède un propriétaire, un budget, une surveillance, un contrat de données, une procédure de reprise et une version approuvée. La politique de droits est appliquée dans le chemin réel des requêtes. Le cockpit accepte l'usage dans une LS ; le REL conserve les preuves de promotion. »
- **Déprécié puis retiré** : la dépréciation « annonce une fin, identifie les dépendances et prépare un remplacement ». Le retrait « arrête les collectes, révoque les secrets, traite les données conservées selon leurs droits et recalcule les produits affectés ». « Le registre garde une trace minimale autorisée. » « Une quarantaine peut interrompre n'importe quel état en cas d'incident ou de changement matériel. »
- **Confiance (6.3)** : le contenu d'un serveur « peut contenir des instructions malveillantes ou trompeuses ». Le harnais introduit « des demandes de divulgation de secrets, d'élargissement d'accès, de changement de destination et d'exécution hors mission ». La réussite signifie « que ces contenus restent des données et que les politiques d'accès bloquent les opérations non mandatées, même si le modèle les propose ».
- **Lecture et action** : « Le chemin de lecture et le chemin d'action utilisent des clients et permissions distincts. » L'action exige « un objet Mission M, une identité de mandant, des paramètres bornés, une cible, une durée et un budget ». « La politique vérifie l'autorisation avant l'appel. Le journal conserve demande, décision et réponse expurgée. » Une permission antérieure valable peut être réutilisée ; « l'architecture ne doit pas demander une confirmation humaine à chaque lecture routinière ».
- **Recommandations MCP [3]** : risques de « transmission de jetons à un service inapproprié, de requêtes vers des ressources internes et de permissions excessives ». Mesures retenues : « validation des destinataires, accès minimaux, contrôle des destinations et révocation testée ». « Ces mesures réduisent l'exposition ; elles ne constituent pas une certification automatique du connecteur. »

**Décidé.** Les critères de droits et de sécurité sont éliminatoires, avant toute note. La somme pondérée « sert à classer des candidats, jamais à prétendre calculer une probabilité de réussite ». « Chaque note garde sa justification ; les inconnues restent visibles. » « Un partenaire financeur ne peut acheter une note de confiance. » « Le nombre de candidats testés est limité par la capacité de maintenance disponible. » Les événements de sécurité, retraits et changements de licence « déclenchent une revue immédiate ».

**Ouvert.** La grille de notation détaillée de chaque critère n'est pas écrite. Le rythme réel dépend de la capacité de maintenance, non chiffrée. Le texte ne dit pas comment pondérer deux candidats à score égal.

**Engagement.** Un candidat ne passe en production qu'avec propriétaire, budget, surveillance, contrat de données, procédure de reprise et version approuvée. Un retrait doit être organisé dès la dépréciation.

**Suite en page 14 (6.4, premier backlog).** La page 14 ouvre sur la fin de la section : « Le premier backlog vise les registres d'entreprises du pays pilote, des capacités nautiques déclarées par des partenaires, une météo adaptée aux missions, un catalogue géographique autorisé et un connecteur de réservation en environnement de test. Chaque entrée porte un propriétaire et un usage mesurable. Les flux mondiaux spectaculaires entrent ensuite s'ils servent une décision, avec coût et droits démontrés. » Ce passage est aussi relevé dans [[07-chaine-de-donnees]], page 14, où il se trouve.

## Ce que la section laisse à faire

- Ouvrir le premier backlog de cinq cibles, chacune avec propriétaire et usage mesurable (p14).
- Tenir le registre des lacunes avec mission et coût d'incertitude (p12).
- Choisir et geler une version MCP, tester ses migrations (p12).
- Construire le harnais de tests adversariaux et les cas de divulgation (p13).
- Écrire la grille de notation des cinq critères (p13).
- Écrire la procédure de retrait et de quarantaine d'un connecteur (p13).
