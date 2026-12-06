/**
 * The same projected polygons, as a PNG — for checking a render without a
 * browser. `node:zlib` is the only dependency: a PNG is a signature, an IHDR, a
 * deflated IDAT of RGBA scanlines and an IEND.
 *
 * This is verification tooling, not a second renderer: the polygons come from
 * `geometrieProjetee`, exactly the ones the SVG writes.
 */

import { deflateSync } from 'node:zlib';

import { geometrieProjetee } from './projection.mjs';

const ENTETE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const TABLE_CRC = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const octet of buffer) c = TABLE_CRC[(c ^ octet) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, donnees) {
  const longueur = Buffer.alloc(4);
  longueur.writeUInt32BE(donnees.length, 0);
  const corps = Buffer.concat([Buffer.from(type, 'ascii'), donnees]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corps), 0);
  return Buffer.concat([longueur, corps, crc]);
}

function couleurRgb(hex) {
  const valeur = hex.replace('#', '');
  return [parseInt(valeur.slice(0, 2), 16), parseInt(valeur.slice(2, 4), 16), parseInt(valeur.slice(4, 6), 16)];
}

function remplirPolygone(tampon, largeur, hauteur, points, [r, g, b], alpha) {
  const ys = points.map(([, y]) => y);
  const debut = Math.max(0, Math.floor(Math.min(...ys)));
  const fin = Math.min(hauteur - 1, Math.ceil(Math.max(...ys)));
  for (let y = debut; y <= fin; y += 1) {
    const croisements = [];
    for (let i = 0; i < points.length; i += 1) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        croisements.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    croisements.sort((a, b) => a - b);
    for (let i = 0; i + 1 < croisements.length; i += 2) {
      const xDebut = Math.max(0, Math.round(croisements[i]));
      const xFin = Math.min(largeur - 1, Math.round(croisements[i + 1]));
      for (let x = xDebut; x <= xFin; x += 1) {
        const index = (y * largeur + x) * 4;
        tampon[index] = Math.round(tampon[index] * (1 - alpha) + r * alpha);
        tampon[index + 1] = Math.round(tampon[index + 1] * (1 - alpha) + g * alpha);
        tampon[index + 2] = Math.round(tampon[index + 2] * (1 - alpha) + b * alpha);
        tampon[index + 3] = 255;
      }
    }
  }
}

/** @returns {{png: Buffer, largeur: number, hauteur: number, polygones: number}} */
export function rendrePng(primitives, options = {}) {
  const geometrie = geometrieProjetee(primitives, options);
  const { largeur, hauteur, faces } = geometrie;
  const pixels = Buffer.alloc(largeur * hauteur * 4);
  for (let i = 0; i < largeur * hauteur; i += 1) {
    pixels[i * 4] = 0x0b;
    pixels[i * 4 + 1] = 0x0f;
    pixels[i * 4 + 2] = 0x14;
    pixels[i * 4 + 3] = 255;
  }
  for (const face of faces) remplirPolygone(pixels, largeur, hauteur, face.points, couleurRgb(face.couleur), 0.82);

  const lignes = Buffer.alloc((largeur * 4 + 1) * hauteur);
  for (let y = 0; y < hauteur; y += 1) {
    lignes[y * (largeur * 4 + 1)] = 0;
    pixels.copy(lignes, y * (largeur * 4 + 1) + 1, y * largeur * 4, (y + 1) * largeur * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largeur, 0);
  ihdr.writeUInt32BE(hauteur, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    ENTETE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(lignes)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return { png, largeur, hauteur, polygones: faces.length };
}
