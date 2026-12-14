#!/usr/bin/env node
/**
 * Aligne index.json sur ce que les fichiers contiennent vraiment.
 *
 * Pour chaque relevé : lit le fichier principal puis ses morceaux, compte les
 * points, les tracés et les fiches, et récrit `count`, `points`, `features`,
 * `records`, `bytes`, `readAt` et `parts`. Affiche chaque écart corrigé.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');
const indexPath = path.join(LAYERS, 'index.json');
const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
const read = (file) => {
  try { return JSON.parse(fs.readFileSync(path.join(LAYERS, file), 'utf8')); } catch { return null; }
};

function filesOf(desc) {
  const list = [];
  const main = `${desc.id}.json`;
  if (fs.existsSync(path.join(LAYERS, main))) list.push(main);
  const parts = fs.readdirSync(LAYERS)
    .filter((f) => f.startsWith(`${desc.id}.part-`) && f.endsWith('.json'))
    .sort();
  list.push(...parts);
  return { list, parts: parts.length };
}

const rows = [];
for (const desc of index.layers) {
  const { list: files, parts: partCount } = filesOf(desc);
  let points = 0, features = 0, records = 0, countries = 0, count = 0, readAt = 0, bytes = 0;
  for (const file of files) {
    bytes += fs.statSync(path.join(LAYERS, file)).size;
    const payload = read(file);
    if (!payload) continue;
    points += Array.isArray(payload.points) ? payload.points.length : 0;
    features += Array.isArray(payload.features) ? payload.features.length : 0;
    records += Array.isArray(payload.records) ? payload.records.length : 0;
    countries += Array.isArray(payload.countries) ? payload.countries.length : 0;
    if (Number.isFinite(Number(payload.count))) count = Number(payload.count);
    if (Number.isFinite(Number(payload.readAt))) readAt = Number(payload.readAt);
  }
  // Un fichier peut ne pas répéter le compte de la source : on garde alors
  // celui de l'index, jamais zéro.
  const next = {
    count: count || Number(desc.count ?? 0),
    points,
    features,
    records,
    bytes,
    readAt: readAt || Number(desc.readAt ?? Date.now()),
  };
  const changes = [];
  for (const key of ['count', 'points', 'features', 'records', 'bytes']) {
    if (Number(desc[key] ?? 0) !== Number(next[key])) {
      changes.push(`${key} ${Number(desc[key] ?? 0)} → ${Number(next[key])}`);
      desc[key] = Number(next[key]);
    }
  }
  if (partCount && Number(desc.parts ?? 0) !== partCount) {
    changes.push(`parts ${Number(desc.parts ?? 0)} → ${partCount}`);
    desc.parts = partCount;
  }
  if (Number(desc.readAt ?? 0) !== Number(next.readAt)) {
    desc.readAt = Number(next.readAt);
    desc.updatedAt = new Date(next.readAt).toISOString();
  }
  if (next.countries && Number(desc.countries ?? 0) !== next.countries) desc.countries = next.countries;
  rows.push({ id: desc.id, changes });
}

fs.writeFileSync(indexPath, JSON.stringify(index, null, 1));
const changed = rows.filter((r) => r.changes.length);
console.log(`${changed.length} relevé(s) corrigés sur ${rows.length}`);
for (const r of changed) console.log(`${r.id.padEnd(30)} ${r.changes.join(' · ')}`);
