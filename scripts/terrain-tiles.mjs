#!/usr/bin/env node
/**
 * terrain-tiles — fabrique nos tuiles d'altitude, une fois, hors ligne.
 *
 *   node scripts/terrain-tiles.mjs --bbox=4.7,45.6,4.9,45.8 --zoom=13 --out=public/tiles/terrain
 *
 * Chaque tuile est une image PNG de 32 × 32 pixels : la hauteur du sol y est
 * encodée sur 16 bits (R = octet haut, G = octet bas) entre MNT_MIN et MNT_MAX.
 * B = 1 quand la case a reçu une altitude, 0 sinon.
 *
 * Source : RGE ALTI de l'IGN, API publique d'altimétrie (data.geopf.fr), lue
 * par lots de 100 points. Une seule fois : l'écran ne relit jamais cette API.
 * Le script est repris là où il s'est arrêté (les tuiles existantes sautent).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ALTI = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json';
const SIZE = 32; // pixels par tuile
const LOT = 100; // points par requête (au-delà : HTTP 400)
const PAUSE = 120; // ms entre deux requêtes
const MNT_MIN = -500;
const MNT_MAX = 5000;

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? '1'];
  }),
);
const bbox = (args.get('bbox') || '4.7,45.6,4.9,45.8').split(',').map(Number);
const Z = Number(args.get('zoom') || 13);
const OUT = args.get('out') || 'public/tiles/terrain';
const [minLon, minLat, maxLon, maxLat] = bbox;

/* ---------- géométrie des tuiles ---------- */
const merY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
const latOfY = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
const tileX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat, z) => Math.floor(merY(lat) * 2 ** z);

/* ---------- encodage PNG minimal ---------- */
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crcBuf]);
}

let table = null;
function crc32(buf) {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function png(width, height, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8 bits par canal
  ihdr[9] = 2; // RVB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0; // filtre 0
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- altitude IGN ---------- */
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function altimetrie(points) {
  const lon = points.map((p) => p.lon.toFixed(5)).join('|');
  const lat = points.map((p) => p.lat.toFixed(5)).join('|');
  const url = `${ALTI}?lon=${lon}&lat=${lat}&resource=ign_rge_alti_wld&delimiter=|&indent=false&measures=false`;
  for (let essai = 0; essai < 4; essai++) {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.status === 429) { await pause(800 * (essai + 1)); continue; }
    if (!res.ok) throw new Error(`altimétrie HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data.elevations) ? data.elevations : [];
    if (list.length !== points.length) throw new Error('altimétrie incomplète');
    return list.map((e) => (typeof e === 'number' ? e : Number(e.z)));
  }
  throw new Error('altimétrie 429 : quota');
}

async function tileAltitudes(x, y, z) {
  // Le nombre de points suit le zoom : une tuile large n'a pas besoin de
  // 1 024 points, et chaque point coûte une requête.
  const G = z <= 8 ? 16 : z <= 10 ? 24 : SIZE;
  const points = [];
  for (let py = 0; py < G; py++) {
    const lat = latOfY((y + (py + 0.5) / G) / 2 ** z);
    for (let px = 0; px < G; px++) {
      const lon = ((x + (px + 0.5) / G) / 2 ** z) * 360 - 180;
      points.push({ lon, lat });
    }
  }
  const grille = [];
  for (let i = 0; i < points.length; i += LOT) {
    const lot = points.slice(i, i + LOT);
    grille.push(...(await altimetrie(lot)));
    if (i + LOT < points.length) await pause(PAUSE);
  }
  if (G === SIZE) return grille;
  const out = new Array(SIZE * SIZE);
  const pas = SIZE / G;
  for (let py = 0; py < SIZE; py++) {
    const sy = Math.min(G - 1, Math.floor(py / pas));
    for (let px = 0; px < SIZE; px++) {
      const sx = Math.min(G - 1, Math.floor(px / pas));
      out[py * SIZE + px] = grille[sy * G + sx];
    }
  }
  return out;
}

function encode(alts) {
  const rgb = Buffer.alloc(SIZE * SIZE * 3);
  for (let i = 0; i < alts.length; i++) {
    const v = alts[i];
    // -99999 est la valeur « pas de donnée » de l'IGN : la case reste vide.
    const ok = Number.isFinite(v) && v > -1000;
    const t = ok ? Math.max(0, Math.min(1, (v - MNT_MIN) / (MNT_MAX - MNT_MIN))) : 0;
    if (ok && v < min) min = v;
    if (ok && v > max) max = v;
    const n = Math.round(t * 65535);
    rgb[i * 3] = (n >> 8) & 255;
    rgb[i * 3 + 1] = n & 255;
    rgb[i * 3 + 2] = ok ? 1 : 0;
  }
  return rgb;
}

/* ---------- plan de couverture ---------- */
const PLAN = args.get('plan');
const BUDGET = Number(args.get('budget') || 0); // secondes ; 0 = pas de limite
const liste = [];
if (PLAN) {
  const plan = JSON.parse(fs.readFileSync(PLAN, 'utf8'));
  for (const zone of plan.zones || []) {
    for (const z of zone.zooms || []) {
      const [a, b, c, d] = zone.bbox;
      for (let x = tileX(a, z); x <= tileX(c, z); x++) {
        for (let y = tileY(d, z); y <= tileY(b, z); y++) liste.push({ z, x, y, zone: zone.name });
      }
    }
  }
} else {
  for (let x = tileX(minLon, Z); x <= tileX(maxLon, Z); x++) {
    for (let y = tileY(maxLat, Z); y <= tileY(minLat, Z); y++) liste.push({ z: Z, x, y, zone: 'bbox' });
  }
}

/* ---------- boucle ---------- */
let faites = 0, sautees = 0, echecs = 0, min = Infinity, max = -Infinity;
const debut = Date.now();
process.stdout.write(`plan : ${liste.length} tuile(s) au total\n`);

for (const t of liste) {
  if (BUDGET && (Date.now() - debut) / 1000 > BUDGET) {
    process.stdout.write('budget de temps atteint : le prochain passage reprend ici\n');
    break;
  }
  const dossier = path.join(OUT, String(t.z));
  fs.mkdirSync(dossier, { recursive: true });
  const fichier = path.join(dossier, `${t.x}_${t.y}.png`);
  if (fs.existsSync(fichier)) { sautees++; continue; }
  try {
    const alts = await tileAltitudes(t.x, t.y, t.z);
    fs.writeFileSync(fichier, png(SIZE, SIZE, encode(alts)));
    faites++;
    if (faites % 25 === 0) process.stdout.write(`${faites} tuile(s) écrite(s) · ${t.zone} ${t.z}/${t.x}/${t.y}\n`);
  } catch (error) {
    echecs++;
    process.stdout.write(`tuile ${t.z}/${t.x}/${t.y} échec : ${error.message}\n`);
  }
}

const secondes = ((Date.now() - debut) / 1000).toFixed(1);
process.stdout.write(
  `\n${faites} tuile(s) écrite(s), ${sautees} déjà là, ${echecs} échec(s) · ` +
  `altitudes ${Number.isFinite(min) ? Math.round(min) : '-'} à ${Number.isFinite(max) ? Math.round(max) : '-'} m · ` +
  `${secondes} s · reste ${Math.max(0, liste.length - faites - sautees)} tuile(s) dans le plan\n`,
);
