#!/usr/bin/env node
/* Sonde de sources — exécute une requête réelle par candidat et rend le code
 * HTTP, les octets reçus et le nombre d'objets. Aucune valeur n'est estimée :
 * ce qui n'est pas mesuré est écrit « — ».
 *
 * Usage : node scripts/probe-sources.mjs [fichier-liste.json] [--json sortie.json]
 */
import { readFile, writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const listPath = args.find((a) => a.endsWith('.json') && !a.startsWith('--'));
const outIdx = args.indexOf('--json');
const outPath = outIdx > -1 ? args[outIdx + 1] : null;

const list = JSON.parse(await readFile(listPath || 'scripts/probe-sources-list.json', 'utf8'));

const pick = (obj, keys) => {
  for (const key of keys) {
    const v = key.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (Array.isArray(v)) return v.length;
  }
  return null;
};

async function probe(item) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), item.timeout || 25000);
  const result = { id: item.id, family: item.family || '', url: item.url, method: item.method || 'GET' };
  try {
    const res = await fetch(item.url, {
      method: item.method || 'GET',
      headers: item.headers || { accept: item.accept || 'application/json' },
      body: item.body,
      redirect: 'follow',
      signal: controller.signal,
    });
    const buffer = Buffer.from(await res.arrayBuffer());
    result.status = res.status;
    result.bytes = buffer.length;
    result.type = (res.headers.get('content-type') || '').split(';')[0];
    result.cors = res.headers.get('access-control-allow-origin') || '—';
    result.ms = Date.now() - started;
    const text = buffer.toString('utf8');
    if (/json/.test(result.type) || /^[[{]/.test(text.trim())) {
      try {
        const data = JSON.parse(text);
        result.count =
          pick(data, [
            'numberMatched', 'numberReturned', 'totalFeatures', 'numFound', 'total_count', 'total',
            'count', 'nhits', 'totalItems', 'totalResults', 'results', 'features', 'records',
            'rows', 'datasets', 'bindings', 'items', 'data', 'occurrences',
          ]) ?? (Array.isArray(data) ? data.length : null);
        const key = ['features', 'records', 'results', 'datasets', 'rows', 'items', 'occurrences', 'data']
          .find((k) => Array.isArray(data && data[k]));
        if (key && data[key][0]) result.sample = Object.keys(data[key][0]).slice(0, 14);
        if (Array.isArray(data) && data[0] && typeof data[0] === 'object') result.sample = Object.keys(data[0]).slice(0, 14);
        if (data && data.type === 'FeatureCollection') result.geom = 'geojson';
      } catch (error) {
        result.note = 'JSON invalide : ' + String(error.message).slice(0, 80);
      }
    } else if (/csv|text\/plain/.test(result.type)) {
      const lines = text.split('\n').filter((l) => l.trim()).length;
      result.count = Math.max(0, lines - 1);
      result.note = 'CSV, en-tête : ' + text.split('\n')[0].slice(0, 120);
    } else if (/html/.test(result.type)) {
      result.note = 'HTML : ' + text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    }
    if (res.status >= 300) result.note = (result.note || '') + ' corps : ' + text.slice(0, 140).replace(/\s+/g, ' ');
  } catch (error) {
    result.status = 0;
    result.error = String(error.message || error).slice(0, 120);
    result.ms = Date.now() - started;
  } finally {
    clearTimeout(timer);
  }
  return result;
}

async function run() {
  const results = [];
  const queue = [...list];
  const workers = Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const item = queue.shift();
      const r = await probe(item);
      results.push(r);
      const c = r.count == null ? '—' : r.count;
      console.log(`${String(r.status).padEnd(3)} ${String(r.bytes ?? 0).padStart(9)}o ${String(c).padStart(8)}  ${r.id}  ${r.url.slice(0, 110)}${r.error ? '  !! ' + r.error : ''}`);
    }
  });
  await Promise.all(workers);
  results.sort((a, b) => list.findIndex((i) => i.id === a.id) - list.findIndex((i) => i.id === b.id));
  if (outPath) await writeFile(outPath, JSON.stringify(results, null, 1));
}

await run();
