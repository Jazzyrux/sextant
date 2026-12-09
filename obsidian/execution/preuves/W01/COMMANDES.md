# Preuves W01 — commandes et sorties observées

Toutes les commandes ci-dessous ont été exécutées dans ce dépôt le 2026-12-09.
Les sorties sont recopiées telles qu'observées, sans arrondi.

## Extrait réel

```bash
node scripts/nautique-extract.mjs
# wrote 67 records to data/nautique/australia-wrecks.json
node scripts/nautique-extract.mjs --check
# ok: 67 real records, retrieved 2026-12-09T07:47:19.877Z
```

## Moteur et jeu de questions

```bash
node --test src/nautique/engine.test.mjs
# ℹ pass 19
# ℹ fail 0
node scripts/replay-questions-nautique.mjs --write
# 21/21 pass (14 dans le domaine, 7 hors domaine)
# evidence written to obsidian/execution/preuves/W01/replay-questions.json
```

## Construction

```bash
npm run build
# ✓ built in 16.93s
# dist/assets/nautique-*.js produit avec index.html et nautique.html
```

## Application servie

```bash
PORT=3015 HOST=0.0.0.0 GEV_ALLOWED_HOSTS=<hôte de prévisualisation> \
  node services/web/server.mjs
```

```text
[web] commit unknown — ready at http://0.0.0.0:3015/
```

```bash
curl -s -o /dev/null -w '%{http_code} %{size_download}\n' \
  -H 'Host: <hôte de prévisualisation>' http://127.0.0.1:3015/nautique.html
# 200
curl -s -o /dev/null -w '%{http_code} %{size_download} %{time_total}\n' \
  http://127.0.0.1:3015/api/shipwrecks
# 200 3629878 13.449659
curl -s http://127.0.0.1:3015/health
# {"ok":true,"service":"sextant-app",...}
```

## Navigateur

Vérifié dans le navigateur de prévisualisation, page `/nautique.html` :

- `Le Batavia est-il lié à une société australienne enregistrée ?` →
  verdict « lien par fixture — non prouvé », 4 fiches, 2 badges fixture,
  `Sources : Wikidata Query Service, 2026-12-09, CC0-1.0`.
- `Quel temps fait-il à Sydney aujourd’hui ?` → « hors périmètre », panneau de
  refus, 0 fiche.
- `Le SS Koombana a-t-il coulé près de Port Hedland ?` → « navire inconnu »,
  1 fiche de couverture.
- `L’épave du Batavia se trouve-t-elle près de Perth ?` → « inconnu »,
  position `-28.491644, 113.791928`, 4 fiches.
- `L’entreprise Batavia Heritage Surveys existe-t-elle ?` → « inconnu »,
  0 fiche, aucune épave choisie.
- Vue `#catalogue` : 8 capacités, statuts affichés.
- Vue `#questions` : 21 questions, dont 7 hors domaine.

Captures produites localement (`parcours-batavia.png`, `catalogue.png`) : elles
ne sont pas versionnées dans la PR, qui ne porte que du texte.

## W02 — dates, origines, historique, corrections (2026-12-09)

```bash
node scripts/nautique-extract.mjs --check
# ok: 67 real records, retrieved 2026-12-09T07:47:19.877Z
node --test src/nautique/engine.test.mjs
# ℹ tests 28  ℹ pass 28  ℹ fail 0
node scripts/replay-questions-nautique.mjs --write
# 29/29 pass (20 dans le domaine, 9 hors domaine)
# evidence written to obsidian/execution/preuves/W01/replay-questions.json
```

La preuve W01 (21/21) reste dans `preuves/W01/replay-questions.json`, telle
qu'observée à W01. La preuve W02 (29/29) est copiée dans
`preuves/W02/replay-questions.json` : le script écrit toujours dans le chemin
W01, le fichier a donc été recopié tel quel.

```bash
PORT=3015 node services/web/server.mjs &
curl -s http://127.0.0.1:3015/api/shipwrecks -o /tmp/sw.json -w '%{http_code} %{size_download}\n'
# 200 3629867
node -e "const j=require('/tmp/sw.json');const a=j.shipwrecks||j.records||j;console.log(a.length)"
# 7979
```

Deux versions datées, même origine Wikidata : l'extrait hors ligne (67
enregistrements, 07:47 UTC) et la route en direct (7 979, 07:54 UTC). Ce n'est
pas une correction. Les deux corrections réelles sont dans
`data/nautique/corrections.json`.

## Ce qui n'a pas pu être exécuté ici

- `qa-front` complet : Chrome a démarré après installation des bibliothèques,
  la géométrie a produit ses captures, mais `scripts/qa-front-guards.mjs` n'a
  pas rendu de rapport local. La preuve qui compte est le passage GitHub Actions
  de la PR.
- Jeu ASIC : `chain/AU/dossier` le documente, aucun CSV/ZIP n'est dans le
  dépôt ni dans `services/hub`.
- `git fetch` par SSH : la clé d'hôte est refusée ; la lecture et l'écriture
  passent par l'application GitHub du chat.
