---
date: 2026-12-23
session: "ATLAS étape 64 — un entrepreneur ne fait pas qu’une passe 7313222726db7432d79f4b14"
sujet: "ATLAS étape 64 — dossier de conversation dans le chat IA : marqueur en tête, relances sans réseau, tableaux Markdown"
type: piege
notes: "[[INDEX]]"
source: "commits 4d4beee1..d2f3bb4f ; prod atlas-etape64-20261223-1..3 ; captures/e64-cas1..6"
statut: apprentissage
---

# ATLAS étape 64 — dossier de conversation dans le chat IA : marqueur en tête, relances sans réseau, tableaux Markdown

Mesuré en prod 390×844 sur les 6 cas : le moteur dossier métier reprend un dossier de conversation encodé en marqueur HTML commentaire (<!--ATLAS-DOSSIER:base64-->) glissé dans la réponse assistant. Piège découvert : le Worker tronque chaque message d'historique à 8000 caractères (AI_CHAT_MAX_CONTENT) ; un marqueur placé en fin de réponse disparaît pour le cas prospection (25 résultats + dossier > 8000), la relance repart alors vers le LLM général. Correctif : marqueur placé EN TÊTE de la réponse, retiré à l'affichage par renderMarkdown (regex commentaire) et relu par extraireDossier (scan arrière de l'historique). Les relances de seuil (concurrents max, effectif, durée, départ, nb d'arrêts, seuil 30 min) sont recalculées sur le dossier ou le cache local en 0–3 s, sans nouvelle requête API lourde ; seule la relance routière appelle la matrice OSRM (1 requête). Les 6 cas passent : demande initiale 3–14 s, relances 1–4 s. Autres correctifs : tableaux Markdown rendus en <table> scrollable et _italiques_ en <em> (inlineMarkdown ne gérait ni tables ni underscores) ; « 1 cellules » corrigé par pluriel ; logistique : critère accessibilité ≤ 30 min vers Orléans ajouté, Villemandeur 74 min passe 2e (2/4) derrière Fleury (2/4, population au-dessus du seuil) ; accueil : libellé statique « Globe ATLAS » au lieu de « Chargement de la scène… », et live-datasets lit d'abord /data/catalogue/ckan.json local (plus de 502 sur la Release en arrière-plan).
