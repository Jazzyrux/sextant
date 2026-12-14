#!/usr/bin/env node
/**
 * Balaye les 126 relevés de public/data/layers/index.json et dit, pour chacun,
 * ce que le fichier contient et ce que le front peut dessiner.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');
const index = JSON.parse(fs.readFileSync(path.join(LAYERS, 'index.json'), 'utf8')).layers;

const read = (file) => {
  try { return JSON.parse(fs.readFileSync(path.join(LAYERS, file), 'utf8')); } catch (error) { return null; }
};

function payloads(desc) {
  const out = [];
  const first = read(`${desc.id}.json`);
  if (first) out.push(first);
  if (first && Array.isArray(first.parts) && first.parts[0]?.file) {
    for (const part of first.parts) {
      const p = read(part.file);
      if (p) out.push(p);
    }
  } else if (typeof desc.parts === 'number') {
    for (let i = 1; i <= 30; i++) {
      const p = read(`${desc.id}.part-${String(i).padStart(2, '0')}.json`);
      if (!p) break;
      out.push(p);
    }
  }
  return out;
}

function countOf(payload) {
  const rows = { points: 0, features: 0, records: 0, countries: 0, coords: 0 };
  for (const p of payload) {
    if (!p) continue;
    if (Array.isArray(p.points)) {
      rows.points += p.points.length;
      for (const q of p.points) if (Number.isFinite(q.lat) && Number.isFinite(q.lon)) rows.coords++;
    }
    if (Array.isArray(p.features)) {
      rows.features += p.features.length;
      for (const f of p.features) {
        const parts = f.parts || f.coordinates || f.geometry?.coordinates;
        if (parts && parts.length) rows.coords++;
      }
    }
    if (Array.isArray(p.records)) rows.records += p.records.length;
    if (Array.isArray(p.countries)) rows.countries += p.countries.length;
  }
  return rows;
}

const rows = [];
for (const desc of index) {
  const payload = payloads(desc);
  const c = countOf(payload);
  const derived = payload.find((p) => p && p.derived)?.derived || null;
  const objects = c.points || c.features || c.records || c.countries || 0;
  let status;
  if (derived) status = 'point dérivé';
  else if (c.points && c.points === c.coords) status = 'points';
  else if (c.features) status = 'tracés';
  else if (objects === 0) status = 'fichier sans objet';
  else status = 'sans coordonnée';
  rows.push({
    id: desc.id, label: desc.label, unit: desc.unit, count: desc.count,
    points: c.points, coords: c.coords, features: c.features, records: c.records, countries: c.countries,
    files: payload.length, status, derived: derived ? derived.method : null,
    note: derived ? derived.note : null
  });
}

fs.writeFileSync('/tmp/layers-scan.json', JSON.stringify(rows, null, 1));
const tally = {};
for (const r of rows) tally[r.status] = (tally[r.status] || 0) + 1;
console.log(JSON.stringify(tally));
for (const r of rows) {
  if (r.status !== 'points' && r.status !== 'tracés' && r.status !== 'point dérivé')
    console.log(String(r.id).padEnd(30), String(r.count).padStart(9), r.status, '| objets', r.points || r.features || r.records || r.countries);
}
