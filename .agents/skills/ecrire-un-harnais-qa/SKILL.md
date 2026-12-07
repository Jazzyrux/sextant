---
name: ecrire-un-harnais-qa
description: Écrire ou étendre un harnais navigateur scripts/qa-*.mjs pour Sextant (Puppeteer, port 4173, mode fixtures, frames déterministes, rapport JSON) et produire une preuve honnête plutôt qu'une capture jolie. À utiliser pour vérifier un comportement d'interface, ou quand une vérification manuelle ne suffit plus.
---

# Écrire un harnais QA

Un harnais existant est le modèle, pas un souvenir : lire un voisin avant
d'écrire. `scripts/qa-firms.mjs` pour le mode fixtures, `scripts/qa-focus-evidence.mjs`
pour les frames déterministes, `scripts/qa-director-sharing.mjs` pour un
aller-retour complet.

## Le contrat que tout harnais respecte

- `--url http://localhost:4173` : il **ne démarre jamais** le serveur.
- `--headful` pour le GPU réel, headless sinon (SwiftShader hors macOS).
- `--fixtures` pour un chemin reproductible hors ligne, sans source vivante.
- `--json <chemin>` pour le rapport, `--screenshots-dir` pour les captures,
  `--smoke` pour une variante courte quand elle existe.
- Sortie non nulle en cas d'échec d'assertion.

## Déterminisme

- Amener la page au premier plan avant de mesurer : un onglet en arrière-plan
  cesse de recevoir des tuiles.
- Pour une séquence visuelle, mettre en pause la boucle de rendu de Cesium et
  rendre chaque frame explicitement avant la capture.
- Attendre `tilesLoaded`/`allTilesLoaded` (jusqu'à 45 s) et consigner
  `tilesSettled` à chaque frame. Un délai dépassé s'écrit `false`.

## Honnêteté du verdict

- Un oracle indisponible fait échouer le run ; il ne devient pas un succès.
- Ne pas inspecter une instance Cesium de compatibilité au hasard : utiliser la
  surface de test de l'instance enregistrée, sinon la sonde ne prouve rien.
- Une capture headless est une preuve relative (A/B, CI) ; la signature visuelle
  se fait en headful sur GPU réel.

## Nettoyage

Fermer navigateur et pages, arrêter les timers possédés, et laisser les preuves
sous `qa-shots/` et `.gev-logs/` (ignorés par Git). Un harnais qui fuit un
Chromium fausse le run suivant.

## Pièges

- Tester une source vivante dans un chemin de CI : passer par `--fixtures`.
- Un flux de tuiles qui arrive en retard rend les captures instables : la porte
  `tilesSettled` existe pour ça.
- Réutiliser les identifiants d'un autre harnais sans vérifier qu'ils existent
  encore : préférer les sélecteurs et surfaces de test documentés.
- Un harnais qui « passe » sans jamais actionner l'interface ne vérifie rien.

## Où lire

`TESTING.md` (scénarios, renderers, fixtures), `scripts/qa-browserEvidence.mjs`
et `scripts/qa-journey-recorder.mjs` (collecte de preuves).
