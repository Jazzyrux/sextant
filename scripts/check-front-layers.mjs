#!/usr/bin/env node
// Sens des couches du front React.
//
// `scripts/front-layers.json` range les chemins du front dans un ordre : le
// premier est la couche basse. Un module ne peut importer que sa couche ou une
// couche plus basse. Un import vers le haut est une erreur nommée, avec le
// fichier et l'import fautif.
//
// Pas de liste d'exceptions : une couche se corrige en descendant la logique,
// jamais en nommant le fichier qui désobéit.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

const FRONT = 'src/front';
const code = /\.(?:[cm]?[jt]sx?)$/;
const tests = (file) => file.endsWith('.test.mjs');
// Une configuration d'outil n'est pas un module du front : elle n'a pas de couche.
const config = (file) => /(?:^|\/)[^/]*\.config\.[cm]?[jt]sx?$/.test(file);
const extensions = ['.tsx', '.ts', '.mjs', '.js', '.jsx'];

/** Read the declared layer order. The order in the file is the permitted order. */
export function readLayers(root) {
  const file = path.join(realpathSync(root), 'scripts/front-layers.json');
  if (!existsSync(file))
    throw new Error('Missing layer declaration: scripts/front-layers.json');
  const declared = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(declared) || declared.length === 0)
    throw new Error('The layer declaration must be a non-empty array');
  const layers = [];
  for (const entry of declared) {
    if (!entry?.name || !Array.isArray(entry.paths) || entry.paths.length === 0)
      throw new Error(`Invalid layer declaration: ${JSON.stringify(entry)}`);
    layers.push({ name: entry.name, paths: entry.paths });
  }
  return layers;
}

/** Layer of a repository-relative file, or null when no declared path contains it. */
export function layerOf(layers, file) {
  for (const layer of layers)
    for (const prefix of layer.paths)
      if (file === prefix || file.startsWith(`${prefix}/`)) return layer;
  return null;
}

/** Static imports, re-exports and literal dynamic imports, without parsing types. */
export function importsOf(source) {
  const found = [];
  const patterns = [
    /\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns)
    for (const match of source.matchAll(pattern)) found.push(match[1]);
  return found;
}

/** Repository path a specifier points at, or null for a package import. */
function targetOf(root, from, specifier) {
  if (specifier.startsWith('@/')) return path.join(root, FRONT, specifier.slice(2));
  if (specifier.startsWith('.'))
    return path.resolve(path.dirname(path.join(root, from)), specifier);
  return null;
}

/** Existing file for a path, trying the extensionless, file and index forms. */
function locate(base) {
  if (existsSync(base) && statSync(base).isFile()) return base;
  for (const extension of extensions)
    if (existsSync(`${base}${extension}`)) return `${base}${extension}`;
  for (const extension of extensions)
    if (existsSync(path.join(base, `index${extension}`)))
      return path.join(base, `index${extension}`);
  return null;
}

/** Check every front module: no import may point at a layer above its own. */
export function checkFrontLayers(root) {
  root = realpathSync(root);
  const layers = readLayers(root);
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      FRONT,
    ],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\0')
    .filter(
      (file) =>
        code.test(file) &&
        !file.includes('/node_modules/') &&
        !tests(file) &&
        !config(file) &&
        existsSync(path.join(root, file)),
    )
    .sort();
  const errors = [];
  let edges = 0;
  for (const file of files) {
    const own = layerOf(layers, file);
    if (!own) {
      errors.push(`${file}: front module outside a declared layer`);
      continue;
    }
    for (const specifier of importsOf(
      readFileSync(path.join(root, file), 'utf8'),
    )) {
      const base = targetOf(root, file, specifier);
      if (!base) continue;
      const resolved = locate(base);
      if (!resolved) {
        errors.push(`${file}: unresolved import ${specifier}`);
        continue;
      }
      // Une feuille de style ou une image n'est pas un module de couche.
      if (!code.test(resolved)) continue;
      const target = path
        .relative(root, resolved)
        .split(path.sep)
        .join('/');
      if (!target.startsWith(`${FRONT}/`)) continue;
      const up = layerOf(layers, target);
      if (!up) {
        errors.push(
          `${file}: import of ${target} leaves the declared layers (${specifier})`,
        );
        continue;
      }
      edges += 1;
      const from = layers.indexOf(own);
      const to = layers.indexOf(up);
      if (to > from)
        errors.push(
          `${file}: layer ${own.name} imports upward into ${up.name}: ${target} (${specifier})`,
        );
    }
  }
  return { files: files.length, layers: layers.length, edges, errors };
}

if (process.argv[1] && process.argv[1].endsWith('check-front-layers.mjs')) {
  const result = checkFrontLayers(process.cwd());
  for (const error of result.errors) console.error(error);
  console.log(
    JSON.stringify({
      files: result.files,
      layers: result.layers,
      edges: result.edges,
      upward: result.errors.length,
    }),
  );
  if (result.errors.length) process.exitCode = 1;
}
