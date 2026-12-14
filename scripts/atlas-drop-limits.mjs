#!/usr/bin/env node
/**
 * Retire un `limite` qui ne coupe rien.
 *
 * Un relevé qui déclare autant d'objets stockés que d'objets publiés par la
 * source n'a rien perdu : le champ est un reste de plafond, pas une coupe. Le
 * script refuse de toucher un fichier où `pointsStockes < publieParSource` :
 * là, il manque des objets, et il faut relire la source, pas effacer la preuve.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');

let cleared = 0;
for (const file of fs.readdirSync(LAYERS).filter((f) => f.endsWith('.json'))) {
  const full = path.join(LAYERS, file);
  const payload = JSON.parse(fs.readFileSync(full, 'utf8'));
  const limite = payload.limite;
  if (!limite) continue;
  const stored = Number(limite.pointsStockes ?? (payload.points || []).length);
  const published = Number(limite.publieParSource ?? payload.count ?? 0);
  if (stored < published) {
    console.log(`${file} : ${published - stored} objets manquants — à relire, limite conservée`);
    continue;
  }
  delete payload.limite;
  payload.meta = { ...(payload.meta || {}), Plafond: 'aucun (source entière)' };
  fs.writeFileSync(full, JSON.stringify(payload));
  cleared += 1;
  console.log(`${file} : limite retirée (${stored} objets, tout est là)`);
}
console.log(`${cleared} relevé(s) nettoyé(s)`);
