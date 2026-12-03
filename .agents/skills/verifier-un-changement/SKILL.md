---
name: verifier-un-changement
description: Vérifier un changement dans Sextant par les portes réelles du projet — tests unitaires, frontières d'import, i18n, build, serveur de dev puis harnais qa-*.mjs — et ne déclarer terminé que ce qui a été exécuté. À utiliser dès qu'une modification doit être dite testée, vérifiée, « ça marche » ou prête à livrer.
---

# Vérifier un changement

Une preuve est une commande exécutée dont la sortie a été lue. Une compilation,
un import qui résout, ou « le fichier a l'air bon » n'en sont pas.

## L'échelle, du plus étroit au plus large

1. `npm test` — la suite unitaire (`scripts/run-unit-tests.mjs`).
2. `npm run test:track` — invariants de suivi ; demande le Chromium de Puppeteer,
   absent du conteneur : à lancer sur l'hôte.
3. `npm run check:boundaries` dès qu'un import, un export de `package.json` ou un
   module de `src/`/`server/` bouge (voir `respecter-les-frontieres`).
4. `npm run i18n` dès qu'une chaîne visible change ; `npm run format:check` dès
   qu'un fichier runtime formaté change.
5. `npm run build` — la seule preuve que le bundle s'assemble réellement.
6. `npm run dev` sur `http://localhost:4173`, puis le harnais `scripts/qa-*.mjs`
   qui couvre la zone touchée. Le harnais ne démarre jamais le serveur : on lui
   passe `--url http://localhost:4173`.

## Ce que la preuve vaut

- Un harnais headless force SwiftShader hors macOS : ses assertions valent, ses
  pixels non. Le rendu réel se juge en `--headful`.
- Ne pas juger une capture sans une frame qui note `tilesSettled: true` ; un
  dépassement de délai s'écrit `false`, jamais promu en succès.
- `--fixtures` prouve un chemin de code, pas l'acceptation d'une source vivante.
- Noter le moteur de rendu avec toute capture (Metal / SwiftShader / `--angle=`).

## Ce qu'on rapporte

La commande exacte, son code de sortie, et le premier message d'erreur utile.
Une vérification non lancée se dit non lancée : c'est une limite, pas un succès.

## Pièges

- `npm test` vert ne dit rien du build : Vite et Cesium résolvent séparément.
- Des lecteurs du projet (`readSkillFiles`, jeux de données) **sautent
  silencieusement** une entrée malformée : l'absence de plainte n'est pas une
  preuve de validité.
- Les harnais écrivent dans `qa-shots/` et `.gev-logs/` : ce sont des preuves
  locales, pas du code à committer.
- Filtrer une vérification dans `head`/`tail` masque le code de sortie : garder
  le statut réel.
- Le port 4173 doit être le serveur qu'on vient de démarrer, pas un serveur
  oublié d'une session précédente.

## Où lire

`TESTING.md` (scénarios, renderers, mode fixtures), `docs/CODE-BOUNDARIES.md`
(portes et format), `docs/PERFORMANCE.md` (mesures de démarrage).
