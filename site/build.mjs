// Construit le site statique et ses données à partir du dépôt.
// Lancé par le workflow sur chaque poussée. Aucun jeton n'est écrit dans le site.
// Usage : node site/build.mjs [--root .] [--out site/dist]

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync, copyFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { lireApi, lireCoffre, lireChaine, lireSources, etatDuDossier, lireJson } from './worker.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };

const ROOT = resolve(opt('root', '.'));
const OUT = resolve(opt('out', 'site/dist'));
const PUBLIC = join(ROOT, 'site/public');
const REPO = process.env.GITHUB_REPOSITORY || 'Jazzyrux/sextant';
const TOKEN = process.env.GITHUB_TOKEN || '';

const erreurs = [];

function marche(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) marche(p, out);
    else if (e.isFile()) out.push({ path: relative(ROOT, p).split(/[\\/]/).join('/'), size: statSync(p).size });
  }
  return out;
}

const lit = (p) => { try { return readFileSync(join(ROOT, p), 'utf8'); } catch { return null; } };

function commitDuDepot() {
  try {
    const t = execSync('git log -1 --format=%H%x00%h%x00%s%x00%aI%x00%an', { cwd: ROOT }).toString().trim();
    const [sha, court, message, date, auteur] = t.split('\0');
    return { sha, court, message, date, auteur };
  } catch {
    const sha = process.env.GITHUB_SHA || '';
    return { sha, court: sha.slice(0, 7), message: 'message non lu', date: null, auteur: null };
  }
}

async function workflows() {
  if (!TOKEN) return [];
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/runs?branch=main&per_page=40`, {
      headers: {
        authorization: 'Bearer ' + TOKEN,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'sextant-build',
      },
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const vus = new Map();
    for (const x of j.workflow_runs || []) {
      if (vus.has(x.workflow_id)) continue;
      vus.set(x.workflow_id, {
        nom: x.name,
        conclusion: x.conclusion || x.status,
        statut: x.status,
        lien: x.html_url,
        date: x.created_at,
      });
    }
    return [...vus.values()];
  } catch (e) {
    console.error('workflows indisponibles :', e.message);
    return [];
  }
}

const fichiers = [
  ...marche(join(ROOT, 'obsidian')),
  ...marche(join(ROOT, 'chain')),
  ...marche(join(ROOT, 'services/registers')),
].map((f) => ({ path: f.path, type: 'blob', size: f.size }));

const api = lireApi(lireJson(lit('services/registers/openapi.json'), null));
const coffre = lireCoffre(fichiers, lit('obsidian/TACHES-GLOBALES.md'));
const sources = lireSources(lireJson(lit('data/sources/layers.json'), null));

function chaine(iso, nom) {
  const c = lireChaine(fichiers, iso, nom);
  const e = etatDuDossier(lireJson(lit(`chain/${iso}/step3-dossier.json`), null));
  c.dossier = lit(`chain/${iso}/step3-dossier.json`) ? `chain/${iso}/step3-dossier.json` : null;
  c.atteint = e.atteint;
  c.plafond_atteint = e.plafond_atteint;
  c.affirmations = e.affirmations;
  return c;
}

if (!api.nombre) erreurs.push('openapi.json illisible ou sans chemin');
if (!coffre.notes_total) erreurs.push('aucune note de volume trouvée');
if (!sources.retenues.length) erreurs.push('aucune couche retenue dans layers.json');

const commit = commitDuDepot();
const etat = {
  genere_le: new Date().toISOString(),
  depot: REPO,
  commit,
  api,
  coffre,
  chaines: [chaine('AO', 'Angola'), chaine('AU', 'Australie')],
  sources,
  workflows: await workflows(),
};

mkdirSync(join(OUT, 'data'), { recursive: true });
for (const f of ['index.html', 'style.css', 'vue.js', 'app.js']) {
  copyFileSync(join(PUBLIC, f), join(OUT, f));
}
writeFileSync(join(OUT, 'data/etat.json'), JSON.stringify(etat, null, 1));
writeFileSync(join(OUT, 'data/version.json'), JSON.stringify({
  sha: commit.sha,
  court: commit.court,
  genere_le: etat.genere_le,
}));

console.log('--- site construit ---');
console.log('commit        :', commit.court, '|', commit.message);
console.log('endpoints     :', api.nombre);
console.log('notes         :', coffre.notes_total, '| tâches :', coffre.taches.total, '| apprentissages :', coffre.apprentissages);
console.log('couches       :', sources.retenues.length, 'retenues /', sources.ecartees.length, 'écartées');
console.log('AO            :', etat.chaines[0].atteint || 'aucun', '| AU :', etat.chaines[1].atteint || 'aucun');
console.log('workflows     :', etat.workflows.length);
console.log('sortie        :', relative(ROOT, OUT));

if (erreurs.length) {
  console.error('ROUGE :', erreurs.join(' ; '));
  process.exit(1);
}
