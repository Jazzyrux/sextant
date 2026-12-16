#!/usr/bin/env node
/**
 * Découpe les ventes DVF publiées en morceaux : un morceau par département et
 * par millésime, sous 20 Mio, avec un index (département, millésime, ventes,
 * octets, `sha256`). La fiche d'une vente est servie depuis son morceau, pas au
 * démarrage.
 *
 *   node scripts/france/dvf-morceaux.mjs --departements 75,90
 *   node scripts/france/dvf-morceaux.mjs --tous
 *
 * Le magasin source `.gev/france/dvf/<annee>/<dept>.jsonl.gz` porte les lignes
 * déjà lues : `[lon, lat, date, nature, prix, commune, code_commune, type,
 * surface, pièces]`. Une ligne sans coordonnée n'est jamais posée à (0,0) : elle
 * est comptée à part, dans `sansCoordonnee`, et le morceau ne la porte pas.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import path from 'node:path';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const STORE = path.join(RACINE, '.gev', 'france', 'dvf');
const OUT = path.join(RACINE, 'public', 'data', 'layers', 'france-dvf');
const INDEX = path.join(OUT, 'index.json');
const MAX_MORCEAU = 20 * 1024 * 1024;

const args = process.argv.slice(2);
const option = (nom) => {
  const i = args.indexOf(nom);
  return i >= 0 ? args[i + 1] : null;
};

const millesimes = () =>
  readdirSync(STORE)
    .filter((nom) => /^\d{4}$/.test(nom))
    .sort();

const departements = () => {
  const liste = option('--departements');
  if (liste) return liste.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);
  const trouves = new Set();
  for (const annee of millesimes()) {
    for (const nom of readdirSync(path.join(STORE, annee))) {
      const code = nom.replace(/\.jsonl\.gz$/, '');
      if (code !== nom) trouves.add(code);
    }
  }
  return [...trouves].sort();
};

/** Une vente compacte : neuf champs, sans le nom de commune déjà porté par le code. */
const vente = ([lon, lat, date, nature, prix, , code, type, surface, pieces]) => [
  Math.round(lon * 1e5) / 1e5,
  Math.round(lat * 1e5) / 1e5,
  date,
  nature,
  prix,
  code,
  type,
  surface ?? null,
  pieces ?? null,
];

async function decouper(dept, annee) {
  const fichier = path.join(STORE, annee, `${dept}.jsonl.gz`);
  if (!existsSync(fichier)) return null;
  const morceaux = [];
  let tampon = [];
  let taille = 0;
  let ventes = 0;
  let sansCoordonnee = 0;
  let lignes = 0;

  const ecrire = () => {
    if (!tampon.length) return;
    const numero = String(morceaux.length + 1).padStart(2, '0');
    const nom = `${dept}-${annee}.part-${numero}.json`;
    const buffer = Buffer.from(
      `{"dept":"${dept}","annee":"${annee}","objects":${tampon.length},"features":[${tampon.join(',')}]}`,
    );
    if (buffer.byteLength > MAX_MORCEAU) {
      throw new Error(`${nom} fait ${buffer.byteLength} o, au-dessus de 20 Mio`);
    }
    writeFileSync(path.join(OUT, nom), buffer);
    morceaux.push({
      file: nom,
      objects: tampon.length,
      bytes: buffer.byteLength,
      sha256: createHash('sha256').update(buffer).digest('hex'),
    });
    tampon = [];
    taille = 0;
  };

  const flux = createReadStream(fichier).pipe(createGunzip());
  for await (const ligne of createInterface({ input: flux, crlfDelay: Infinity })) {
    if (!ligne) continue;
    lignes += 1;
    const champs = JSON.parse(ligne);
    if (typeof champs[0] !== 'number' || typeof champs[1] !== 'number') {
      sansCoordonnee += 1;
      continue;
    }
    ventes += 1;
    const texte = JSON.stringify(vente(champs));
    if (taille + texte.length + 1 > MAX_MORCEAU) ecrire();
    tampon.push(texte);
    taille += texte.length + 1;
  }
  ecrire();
  return {
    code: dept,
    annee,
    lignes,
    ventes,
    sansCoordonnee,
    bytes: morceaux.reduce((somme, m) => somme + m.bytes, 0),
    parts: morceaux,
    sourceUrl: `https://files.data.gouv.fr/geo-dvf/latest/csv/${annee}/departements/${dept}.csv.gz`,
  };
}

async function principal() {
  await mkdir(OUT, { recursive: true });
  const index = existsSync(INDEX)
    ? JSON.parse(await readFile(INDEX, 'utf8'))
    : { ok: false, id: 'france-dvf', departments: [], millesimes: [] };
  index.departments ||= [];
  const faits = new Set(index.departments.map((d) => `${d.code}-${d.annee}`));
  let echecs = 0;

  for (const dept of departements()) {
    for (const annee of millesimes()) {
      if (faits.has(`${dept}-${annee}`)) continue;
      try {
        const entree = await decouper(dept, annee);
        if (!entree) continue;
        index.departments.push(entree);
        index.departments.sort((a, b) => a.code.localeCompare(b.code) || a.annee.localeCompare(b.annee));
        index.millesimes = [...new Set(index.departments.map((d) => d.annee))].sort();
        index.ventes = index.departments.reduce((somme, d) => somme + d.ventes, 0);
        index.sansCoordonnee = index.departments.reduce((somme, d) => somme + d.sansCoordonnee, 0);
        index.octets = index.departments.reduce((somme, d) => somme + d.bytes, 0);
        index.updatedAt = new Date().toISOString();
        await writeFile(INDEX, `${JSON.stringify(index, null, 1)}\n`);
        console.log(
          `${dept}-${annee} ${entree.ventes} ventes, ${entree.parts.length} morceau(x), ` +
            `${entree.bytes} o, ${entree.sansCoordonnee} sans coordonnée`,
        );
      } catch (error) {
        echecs += 1;
        console.log(`${dept}-${annee} ÉCHEC : ${String(error?.message || error).slice(0, 200)}`);
      }
    }
  }
  const manquants = index.departments.flatMap((d) =>
    d.parts.filter((p) => !existsSync(path.join(OUT, p.file))).map((p) => p.file),
  );
  index.ventes = index.departments.reduce((somme, d) => somme + d.ventes, 0);
  index.sansCoordonnee = index.departments.reduce((somme, d) => somme + d.sansCoordonnee, 0);
  index.octets = index.departments.reduce((somme, d) => somme + d.bytes, 0);
  index.millesimes = [...new Set(index.departments.map((d) => d.annee))].sort();
  index.ok = echecs === 0 && manquants.length === 0 && index.departments.length > 0;
  index.updatedAt = new Date().toISOString();
  await writeFile(INDEX, `${JSON.stringify(index, null, 1)}\n`);
  console.log(
    JSON.stringify(
      { ventes: index.ventes, octets: index.octets, morceaux: index.departments.reduce((s, d) => s + d.parts.length, 0) },
      null,
      1,
    ),
  );
}

await principal();
