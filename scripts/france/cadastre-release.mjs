#!/usr/bin/env node
/**
 * Publie les morceaux d'un lot de départements en Release GitHub.
 *
 *   node scripts/france/cadastre-release.mjs <tag> [05,06]
 *
 * Deux modes, une seule sortie :
 *   - les morceaux sont déjà sur le disque (première sortie du dépôt) : ils
 *     sont vérifiés par leur `sha256`, puis envoyés ;
 *   - ils manquent (lots suivants) : `traiterDepartement` les écrit dans un
 *     dossier temporaire, sans jamais entrer dans le dépôt, puis les envoie.
 *
 * Un fichier de Release se télécharge en HTTPS direct :
 *   https://github.com/Jazzyrux/sextant/releases/download/<tag>/<fichier>
 * `manifest.json` porte, pour chaque département, parcelles, octets, mailles et
 * le `sha256` de chaque morceau. Le script refuse un morceau de plus de 2 Gio et
 * s'arrête au premier envoi refusé.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { traiterDepartement } from './cadastre-departement.mjs';

const REPO = 'Jazzyrux/sextant';
const RACINE = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(RACINE, 'public', 'data', 'layers', 'france-cadastre');
const LIMITE = 2 * 1024 * 1024 * 1024;

const tag = process.argv[2];
if (!tag) {
  console.error('usage : node scripts/france/cadastre-release.mjs <tag> [dept,dept]');
  process.exit(2);
}

const lots = JSON.parse(await readFile(path.join(OUT, 'lots.json'), 'utf8'));
const liste = process.argv[3]
  ? process.argv[3].split(',').map((c) => c.trim().toUpperCase()).filter(Boolean)
  : lots[tag];
if (!liste?.length) {
  console.error(`Le tag ${tag} ne nomme aucun département (lots.json ou argument).`);
  process.exit(2);
}

const sha256 = async (chemin) =>
  createHash('sha256').update(await readFile(chemin)).digest('hex');
const urlDe = (fichier) =>
  `https://github.com/${REPO}/releases/download/${tag}/${encodeURIComponent(fichier)}`;

/** Le lot est déjà sur le disque : on le vérifie contre l'index publié. */
async function depuisIndex() {
  const index = JSON.parse(await readFile(path.join(OUT, 'index.json'), 'utf8'));
  const departments = [];
  const fichiers = [];
  for (const code of liste) {
    const entree = index.departments.find((d) => d.code === code);
    if (!entree) throw new Error(`${code} absent de l'index`);
    const parts = [];
    for (const part of entree.parts) {
      const chemin = path.join(OUT, part.file);
      if (!existsSync(chemin)) throw new Error(`${part.file} manque sur le disque`);
      const taille = (await stat(chemin)).size;
      const empreinte = await sha256(chemin);
      if (taille !== part.bytes || empreinte !== part.sha256)
        throw new Error(`${part.file} ne correspond plus à l'index`);
      parts.push({ file: part.file, objects: part.objects, bytes: taille, sha256: empreinte });
      fichiers.push(chemin);
    }
    departments.push({
      code,
      parcelles: entree.parcelles,
      sansGeometrie: entree.sansGeometrie ?? 0,
      sommets: entree.sommets ?? 0,
      features: entree.features ?? entree.parcelles,
      archiveBytes: entree.archiveBytes ?? 0,
      bytes: parts.reduce((somme, p) => somme + p.bytes, 0),
      parts,
      bbox: entree.bbox ?? null,
      maillesDetail: index.mailles?.[code] ?? [],
      annonceWfs: entree.annonceWfs ?? null,
      ecartWfs: entree.ecartWfs ?? null,
      readAt: new Date().toISOString(),
    });
    console.log(`${code} ${entree.parcelles} parcelles, ${parts.length} morceaux vérifiés`);
  }
  return { departments, fichiers };
}

/** Les morceaux manquent : on les fabrique hors du dépôt. */
async function depuisSource() {
  const racineTemp = await mkdtemp(path.join(tmpdir(), 'cadastre-release-'));
  const outDir = path.join(racineTemp, 'parts');
  const storeDir = path.join(racineTemp, 'archives');
  await mkdir(outDir, { recursive: true });
  const departments = [];
  const fichiers = [];
  for (const code of liste) {
    const entree = await traiterDepartement(code, {
      outDir,
      storeDir,
      garder: false,
      onProgress: (n) => console.log(`${code} ${n} parcelles lues…`),
    });
    departments.push({
      code,
      parcelles: entree.parcelles,
      sansGeometrie: entree.sansGeometrie,
      sommets: entree.sommets,
      features: entree.features,
      archiveBytes: entree.archiveBytes,
      bytes: entree.bytes,
      parts: entree.parts,
      bbox: entree.bbox ?? null,
      maillesDetail: entree.maillesDetail,
      annonceWfs: entree.annonceWfs,
      ecartWfs: entree.ecartWfs,
      readAt: entree.readAt,
    });
    for (const part of entree.parts) fichiers.push(path.join(outDir, part.file));
    console.log(
      `${code} ${entree.parcelles} parcelles, ${entree.parts.length} morceaux, ${entree.bytes} o`,
    );
  }
  return { departments, fichiers };
}

const dejaPublie = liste.every((code) =>
  existsSync(path.join(OUT, `${code}.part-01.json`)),
);
const { departments, fichiers } = dejaPublie ? await depuisIndex() : await depuisSource();

const tousLesMorceaux = departments.flatMap((d) => d.parts);
const trop = tousLesMorceaux.filter((p) => p.bytes >= LIMITE);
if (trop.length) {
  console.error(`Refus : ${trop[0].file} fait ${trop[0].bytes} o, au-delà de 2 Gio.`);
  process.exit(3);
}

const racineTemp = await mkdtemp(path.join(tmpdir(), 'cadastre-manifeste-'));
const manifeste = {
  id: 'france-cadastre',
  tag,
  repo: REPO,
  generatedAt: new Date().toISOString(),
  departements: departments.length,
  parcelles: departments.reduce((somme, d) => somme + d.parcelles, 0),
  octets: departments.reduce((somme, d) => somme + d.bytes, 0),
  departments: departments.map((d) => ({
    ...d,
    parts: d.parts.map((p) => ({ ...p, url: urlDe(p.file) })),
  })),
};
const cheminManifeste = path.join(racineTemp, 'manifest.json');
await writeFile(cheminManifeste, `${JSON.stringify(manifeste, null, 1)}\n`);

const aEnvoyer = [...fichiers, cheminManifeste];

function gh(args) {
  const resultat = spawnSync('gh', args, { encoding: 'utf8', env: process.env });
  if (resultat.error) throw resultat.error;
  return resultat;
}

// `gh` est présent sur les runners Actions ; en local sans jeton, il refuse et
// le message est explicite. Le script ne masque jamais cet échec.
const vue = gh(['release', 'view', tag, '--repo', REPO]);
if (vue.status !== 0) {
  const creation = gh([
    'release', 'create', tag, '--repo', REPO,
    '--title', `Cadastre — ${tag}`,
    '--notes', `Morceaux de géométrie cadastrale (${departments.length} départements, ` +
      `${manifeste.parcelles} parcelles, ${manifeste.octets} octets). ` +
      'Le manifeste porte le sha256 de chaque morceau.',
  ]);
  if (creation.status !== 0) {
    console.error(creation.stderr || creation.stdout);
    process.exit(4);
  }
}

const envoi = gh(['release', 'upload', tag, ...aEnvoyer, '--repo', REPO, '--clobber']);
if (envoi.status !== 0) {
  console.error(envoi.stderr || envoi.stdout);
  process.exit(5);
}

const urlManifeste = urlDe('manifest.json');
console.log(JSON.stringify({
  ok: true,
  tag,
  departements: manifeste.departements,
  parcelles: manifeste.parcelles,
  octets: manifeste.octets,
  morceaux: tousLesMorceaux.length,
  manifeste: urlManifeste,
}, null, 1));
