#!/usr/bin/env node
/**
 * Publie les morceaux du catalogue CKAN en assets de Release, puis met le
 * manifeste à jour avec les URL de Release.
 *
 * GitHub Actions fournit `GH_TOKEN` ; aucun jeton personnel n'est nécessaire.
 *
 *   GH_TOKEN=… node scripts/ckan-catalogue-release.mjs ckan-2026-12-14
 *
 * Le script est idempotent : une Release existante est réutilisée, un asset
 * déjà présent de même taille n'est pas renvoyé.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'Jazzyrux/sextant';
const tag = process.argv[2];
if (!tag) {
  console.error('Usage : node scripts/ckan-catalogue-release.mjs <tag>');
  process.exit(1);
}
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!token) {
  console.error('GH_TOKEN absent : la publication passe par GitHub Actions.');
  process.exit(1);
}

const partsDir = path.resolve('.gev/pipeline/ckan/parts');
const files = fs.readdirSync(partsDir).filter((name) => name.endsWith('.json')).sort();
if (!files.length) {
  console.error(`Aucun morceau dans ${partsDir}`);
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Appel API avec reprise : un envoi de quatre-vingts morceaux laisse parfois
 * tomber la connexion (write EPIPE). On réessaie au lieu de tout arrêter ; les
 * morceaux déjà envoyés sont reconnus à leur taille au passage suivant.
 */
async function api(method, url, body, attempts = 4) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status >= 500 && attempt < attempts - 1) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      return res;
    } catch (error) {
      if (attempt >= attempts - 1) throw error;
      await sleep(1000 * (attempt + 1));
    }
  }
}

async function ensureRelease() {
  const existing = await api('GET', `https://api.github.com/repos/${REPO}/releases/tags/${tag}`);
  if (existing.ok) {
    const release = await existing.json();
    console.log(`Release ${tag} existe (${release.assets.length} assets).`);
    return release;
  }
  const created = await api('POST', `https://api.github.com/repos/${REPO}/releases`, {
    tag_name: tag,
    name: `Catalogue CKAN ${tag}`,
    body: 'Morceaux du catalogue de jeux de données, lus par le relais /api/catalogue/asset.',
    draft: false,
    prerelease: false,
  });
  if (!created.ok) throw new Error(`Release non créée : HTTP ${created.status} ${await created.text()}`);
  const release = await created.json();
  console.log(`Release ${tag} créée.`);
  return release;
}


/**
 * Le manifeste déjà publié pour ce tag, ou null. Sert de plancher : un passage
 * ne remplace jamais un catalogue plus complet que le sien.
 */
async function publishedManifest() {
  try {
    const res = await fetch(`https://github.com/${REPO}/releases/download/${tag}/ckan.json`, {
      redirect: 'follow',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const manifestFile = path.resolve('public/data/catalogue/ckan.json');
const next = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const current = await publishedManifest();
if (current) {
  const mauvais =
    (Number(current.total) || 0) > (Number(next.total) || 0) ||
    (Number(current.parts) || 0) > (Number(next.parts) || 0);
  if (mauvais) {
    console.error(
      `Publication refusée : le manifeste publié est plus complet ` +
        `(${current.total} entrées, ${current.parts} morceaux) que celui de ce passage ` +
        `(${next.total} entrées, ${next.parts} morceaux). Rien n'est remplacé ; ` +
        `le meilleur manifeste connu reste servi.`,
    );
    process.exit(1);
  }
  console.log(
    `Manifeste publié : ${current.total} entrées, ${current.parts} morceaux. ` +
      `Ce passage : ${next.total} entrées, ${next.parts} morceaux.`,
  );
}

const release = await ensureRelease();
const present = new Map(release.assets.map((asset) => [asset.name, asset]));

let uploaded = 0;
let skipped = 0;
for (const name of files) {
  const file = path.join(partsDir, name);
  const size = fs.statSync(file).size;
  const asset = present.get(name);
  if (asset && asset.size === size) {
    skipped += 1;
    continue;
  }
  if (asset) await api('DELETE', `https://api.github.com/repos/${REPO}/releases/assets/${asset.id}`);
  const body = execFileSync(
    'curl',
    [
      '-sS',
      '--retry',
      '3',
      '--retry-delay',
      '2',
      '--retry-all-errors',
      '--max-time',
      '180',
      '-X',
      'POST',
      '-H',
      `Authorization: Bearer ${token}`,
      '-H',
      'Content-Type: application/json',
      '-H',
      'Accept: application/vnd.github+json',
      `https://uploads.github.com/repos/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
      '--data-binary',
      `@${file}`,
    ],
    { maxBuffer: 8 * 1024 * 1024 },
  ).toString();
  const answer = JSON.parse(body || '{}');
  if (!answer.id) throw new Error(`Asset ${name} refusé : ${body.slice(0, 200)}`);
  uploaded += 1;
  if (uploaded % 20 === 0) console.log(`${uploaded} morceaux envoyés…`);
}

// Le manifeste reprend les URL de Release et la même mise en page.
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
manifest.tag = tag;
for (const layer of manifest.layers)
  for (const part of layer.parts)
    part.url = `https://github.com/${REPO}/releases/download/${tag}/${part.name}`;
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
console.log(
  JSON.stringify({ tag, assets: files.length, uploaded, skipped, manifest: manifestFile }, null, 1),
);
