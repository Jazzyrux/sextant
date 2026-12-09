// Construit l'application Sextant (Vite) pour une publication statique sous un sous-chemin.
// Usage : node site/build-app.mjs [--out site/dist] [--base /sextant/]
//
// Le dépôt se construit avec `npm run build` (= `vite build`), racine du dépôt,
// sans `base` : la sortie vise un serveur qui sert la racine `/`. GitHub Pages sert
// un dépôt de projet sous `/sextant/`. On passe donc `base` et `outDir` en ligne
// de commande, sans modifier la configuration du dépôt.
//
// La ligne de commande est utilisée et non l'API : le greffon Cesium remplace la
// clé `build` de la configuration quand on la passe à l'API, et perd alors le
// dossier de sortie.

import { resolve, join } from 'node:path';
import { existsSync, renameSync, copyFileSync, rmSync, readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf('--' + k);
  return i >= 0 ? args[i + 1] : d;
};

const ROOT = resolve(opt('root', '.'));
const OUT = resolve(opt('out', 'site/dist'));
const BASE = opt('base', process.env.SITE_BASE || '/sextant/');
const VITE = join(ROOT, 'node_modules', '.bin', 'vite');

console.log('application   :', ROOT);
console.log('base          :', BASE);
console.log('sortie        :', OUT);

const run = spawnSync(
  VITE,
  ['build', '--base', BASE, '--outDir', OUT, '--emptyOutDir', '--logLevel', 'warn'],
  { cwd: ROOT, stdio: 'inherit', env: process.env },
);
if (run.status !== 0) {
  console.error('ROUGE : la construction de l application a échoué');
  process.exit(run.status || 1);
}

// Le greffon Cesium écrit ses fichiers sous `<sortie>/<base>/cesium` (il colle la
// base au dossier de sortie). L'index.html les demande sous `<base>/cesium`.
// On remonte donc ce dossier pour que les deux se rejoignent.
const sousDossier = BASE.replace(/^\/|\/$/g, '');
const decale = join(OUT, sousDossier, 'cesium');
const voulu = join(OUT, 'cesium');
if (existsSync(decale) && !existsSync(voulu)) {
  renameSync(decale, voulu);
  rmSync(join(OUT, sousDossier), { recursive: true, force: true });
  console.log('cesium        : fichiers remontés sous', voulu);
}

// Le front React (nautique + /statut/) est construit dans le même dossier, avec
// la même base. Il vient APRÈS le build du globe : `vite.nautique.config.js` a
// `emptyOutDir: false`, donc `index.html` et les deux chunks du globe gardent
// leurs octets. Il vient AVANT la correction des chemins d'images, pour que
// `/logo.svg` devienne `<base>/logo.svg` aussi dans ces deux pages.
const front = spawnSync(
  VITE,
  ['build', '--config', 'vite.nautique.config.js', '--base', BASE, '--outDir', OUT, '--logLevel', 'warn'],
  { cwd: ROOT, stdio: 'inherit', env: process.env },
);
if (front.status !== 0) {
  console.error('ROUGE : la construction du front React a échoué');
  process.exit(front.status || 1);
}
console.log('front         : nautique et statut construits dans', OUT);

// Un navigateur demande /favicon.ico quand aucune icône ne répond. L'icône PNG
// du dépôt sert de réponse pour éviter un 404 à la racine.
const ico = join(OUT, 'favicon.ico');
const png = join(OUT, 'icons', 'icon-32.png');
if (!existsSync(ico) && existsSync(png)) {
  copyFileSync(png, ico);
  console.log('favicon       : icons/icon-32.png copié en favicon.ico');
}

// Trois images sont nommées par un chemin absolu dans le code de l'application
// (`/logo.svg`, `/mic.svg`, `/pin.svg`). Un site de projet ne sert pas la racine
// du domaine : on ajoute la base à ces chemins dans les fichiers produits.
const IMAGES = ['/logo.svg', '/mic.svg', '/pin.svg'];
function corriger(texte) {
  let sortie = texte;
  for (const nom of IMAGES) {
    sortie = sortie.split(BASE + nom.slice(1)).join('\u0000');
    sortie = sortie.split(nom).join(BASE + nom.slice(1));
    sortie = sortie.split('\u0000').join(BASE + nom.slice(1));
  }
  return sortie;
}

function fichiers(dossier, out = []) {
  for (const e of readdirSync(dossier, { withFileTypes: true })) {
    const p = join(dossier, e.name);
    if (e.isDirectory()) fichiers(p, out);
    else if (/\.(html|js|css)$/.test(e.name)) out.push(p);
  }
  return out;
}

let retouches = 0;
for (const fichier of fichiers(OUT)) {
  if (statSync(fichier).size > 20 * 1024 * 1024) continue;
  const avant = readFileSync(fichier, 'utf8');
  const apres = corriger(avant);
  if (apres !== avant) {
    writeFileSync(fichier, apres);
    retouches += 1;
  }
}
console.log('images        : chemins absolus corrigés dans', retouches, 'fichier(s)');

// Avis de version statique : dit à l'écran ce qui ne tourne pas ici, et répond
// aux appels serveur de la page par un refus net au lieu d'un 404 de fichier.
const avis = readFileSync(join(ROOT, 'site/app/statique.js'));
copyFileSync(join(ROOT, 'site/app/statique.js'), join(OUT, 'statique.js'));
// L'empreinte du fichier est dans l'adresse : un navigateur qui a gardé la
// version précédente en cache prend la nouvelle quand le fichier change.
const empreinte = createHash('sha256').update(avis).digest('hex').slice(0, 8);
const index = join(OUT, 'index.html');
let html = readFileSync(index, 'utf8');
const balise = `<script src="${BASE}statique.js?v=${empreinte}"></script>`;
html = html.replace(/\s*<script src="[^"]*statique\.js[^"]*"><\/script>/, '');
if (html.includes('</head>')) {
  html = html.replace('</head>', `  ${balise}\n</head>`);
  writeFileSync(index, html);
} else {
  console.error('ROUGE : </head> absent de index.html');
  process.exit(1);
}
console.log('avis          : statique.js ajouté à index.html (v=' + empreinte + ')');

for (const attendu of ['index.html', 'statique.js', 'cesium/Cesium.js', 'cesium/Widgets/widgets.css']) {
  if (!existsSync(join(OUT, attendu))) {
    console.error('ROUGE : fichier attendu absent :', attendu);
    process.exit(1);
  }
}
console.log('application prête sous', OUT);
