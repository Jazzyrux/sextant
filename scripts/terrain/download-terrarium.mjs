#!/usr/bin/env node
/**
 * terrain-terrarium — télécharge les tuiles d'altitude déjà fabriquées.
 *
 *   node scripts/terrain/download-terrarium.mjs --plan=scripts/terrain/zones.json --out=.tiles-cache
 *
 * Source : projet public elevation-tiles-prod, tuiles Terrarium
 * `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`.
 * Aucune clé, aucun quota de points. L'altitude est encodée dans l'image :
 * hauteur = (R × 256 + G + B / 256) − 32768 mètres.
 *
 * On republie la tuile telle quelle : le client décode cet encodage.
 * Reprise : une tuile déjà présente et non vide est sautée.
 */
import fs from 'node:fs';
import path from 'node:path';

const TUILE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? '1'];
  }),
);
const PLAN = args.get('plan') || 'scripts/terrain/zones.json';
const OUT = args.get('out') || '.tiles-cache';
const PARALLELE = Number(args.get('parallel') || 8);

const merY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
const tileX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat, z) => Math.floor(merY(lat) * 2 ** z);

const plan = JSON.parse(fs.readFileSync(PLAN, 'utf8'));
const liste = [];
const vus = new Set();
for (const zone of plan.zones || []) {
  for (const z of zone.zooms || []) {
    const [a, b, c, d] = zone.bbox;
    for (let x = tileX(a, z); x <= tileX(c, z); x++) {
      for (let y = tileY(d, z); y <= tileY(b, z); y++) {
        const cle = `${z}/${x}/${y}`;
        if (vus.has(cle)) continue;
        vus.add(cle);
        liste.push({ z, x, y, cle });
      }
    }
  }
}

process.stdout.write(`plan : ${liste.length} tuile(s) à télécharger\n`);

let faites = 0, sautees = 0, echecs = 0, octets = 0;
const debut = Date.now();

async function une(t) {
  const dossier = path.join(OUT, String(t.z));
  fs.mkdirSync(dossier, { recursive: true });
  const fichier = path.join(dossier, `${t.x}_${t.y}.png`);
  if (fs.existsSync(fichier) && fs.statSync(fichier).size > 500) { sautees++; return; }
  const url = `${TUILE}/${t.z}/${t.x}/${t.y}.png`;
  for (let essai = 0; essai < 3; essai++) {
    try {
      const res = await fetch(url);
      // Hors couverture Terrarium : 404, la case restera vide.
      if (res.status === 404) { echecs++; return; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(fichier, buf);
      faites++;
      octets += buf.length;
      if (faites % 50 === 0) process.stdout.write(`${faites} tuile(s) téléchargée(s)\n`);
      return;
    } catch (error) {
      if (essai === 2) { echecs++; process.stdout.write(`échec ${t.cle} : ${error.message}\n`); return; }
      await new Promise((r) => setTimeout(r, 400 * (essai + 1)));
    }
  }
}

let i = 0;
async function ouvrier() {
  while (i < liste.length) {
    const t = liste[i++];
    await une(t);
  }
}
await Promise.all(Array.from({ length: PARALLELE }, ouvrier));

const secondes = ((Date.now() - debut) / 1000).toFixed(1);
process.stdout.write(
  `\n${faites} tuile(s) téléchargée(s), ${sautees} déjà là, ${echecs} hors couverture ou échec · ` +
  `${(octets / 1048576).toFixed(1)} Mo · ${secondes} s\n`,
);
