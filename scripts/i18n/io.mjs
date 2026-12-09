/**
 * Layer 1 — repository and catalogue access.
 *
 * Reads the working tree (via git) and the locale JSON files. It returns data
 * and takes no decision about what the data means.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
export const LOCALES_DIR = path.join(ROOT, 'src/i18n/locales');
export const SAME_AS_ENGLISH = path.join(ROOT, 'src/i18n/same-as-english.json');

export function trackedFiles(...pathspecs) {
  return (
    execFileSync(
      'git',
      [
        'ls-files',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        ...pathspecs,
      ],
      {
        cwd: ROOT,
        encoding: 'utf8',
      },
    )
      .split('\n')
      .filter(Boolean)
      // The index still lists a file moved or deleted without git mv / git rm.
      .filter((file) => existsSync(path.join(ROOT, file)))
  );
}

/** Markup checked for unmarked text: the page and its views. */
export function markupFiles() {
  return trackedFiles('index.html', 'src/ui/views/*.vue');
}

export function sourceFiles() {
  return trackedFiles(
    'src/*.js',
    'src/*.mjs',
    'src/**/*.js',
    'src/**/*.mjs',
    'src/**/*.vue',
  ).filter(
    (file) =>
      !file.startsWith('src/i18n/') &&
      !/\.test\.mjs$|\/testSupport\//.test(file),
  );
}

/**
 * A file's markup; for a single-file component, its template block without
 * interpolations, which are code: their t() calls are read with the sources.
 */
export function readMarkup(file) {
  const source = readFileSync(path.join(ROOT, file), 'utf8');
  if (!file.endsWith('.vue')) return source;
  const start = source.indexOf('<template>');
  const end = source.lastIndexOf('</template>');
  if (start === -1) return '';
  return source
    .slice(start + '<template>'.length, end)
    .replace(/\{\{[\s\S]*?\}\}/g, '');
}

export function catalogPath(locale) {
  return path.join(LOCALES_DIR, `${locale}.json`);
}

export function readCatalog(locale) {
  return JSON.parse(readFileSync(catalogPath(locale), 'utf8'));
}

export function shippedLocales() {
  return trackedFiles('src/i18n/locales/*.json').map((file) =>
    path.basename(file, '.json'),
  );
}

/** Messages a locale keeps exactly as in English, on purpose. */
export function readSameAsEnglish(locale) {
  const lists = JSON.parse(readFileSync(SAME_AS_ENGLISH, 'utf8'));
  return new Set(lists[locale] || []);
}

export function readSource(file) {
  return readFileSync(path.join(ROOT, file), 'utf8');
}
