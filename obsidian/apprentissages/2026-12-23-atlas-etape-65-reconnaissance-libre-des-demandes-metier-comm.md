---
date: 2026-12-23
session: "ATLAS étape 65 — la demande libre doit entrer dans le dossier 7313222726db7432d79f4b14"
sujet: "ATLAS étape 65 — reconnaissance libre des demandes métier, communes par nom, 503 en note de source"
type: piege
notes: "[[INDEX]]"
source: "commits 6714190a..857c265a ; prod atlas-etape65-20261223-1 et -2 ; captures/e65-phrase-libre.png, e65-phrase-libre-relance.png, e65-tableau-30-formulations.png"
statut: apprentissage
---

# ATLAS étape 65 — reconnaissance libre des demandes métier, communes par nom, 503 en note de source

Mesuré en prod 390×844 : la phrase libre « Je veux ouvrir une boulangerie dans le 28 à Châteaudun, Mainvilliers ou Saint-Lubin-des-Joncherets. Moins de 2 concurrents dans la commune, local sous 1 600 €/m². Classe les communes. » entre dans le dossier métier (3,5–3,9 s, marqueur vrai, tableau rendu), puis 3 relances (1,2–3,6 s) : plafond 3 concurrents, accès ≤ 20 min de Châteaudun (OSRM), concurrents de la commune qui passe. 30 formulations libres (6 cas × 5) passent 30/30, 90 relances locales passent 90/90. Pièges : (1) estDossierMetier dépendait du NAF explicite et de gabarits ; il faut déduire le scénario et le NAF de l'activité (boulangerie→10.71C, transporteurs→49.41A, nettoyage→81.22Z, pharmacie→47.73Z) sans casser la recherche « Cas d’usage boulangerie » qui doit rester sur atlas_cases ; (2) un département s'écrit aussi « dans le 28 » ou « dans le 08 », et une commune nommée sans département doit être résolue par geo.api.gouv.fr/communes?nom= puis le département déduit du code INSEE ; normaliser traits d'union et accents (saint lubin des joncherets) ; (3) sans zone, répondre par UNE question de précision, jamais retomber dans l'agent générique ; (4) un outil transitoire (SOURCE_TRANSITOIRE/503) devient une note de source dans la vérification, pas un BLOCAGE ; (5) regex population : « plus de 15 000 habitants » exige \s+ avant le nombre ; (6) un onglet de test saturé peut recevoir un 502 « Site unavailable » de l'hébergeur : rouvrir un onglet neuf pour la preuve. La clé de push habituelle (/mnt/archil/buffy/home/atlas-secrets/keys.env, script sextant-git-key.sh) était absente de cette session : commits locaux seulement.
