#!/usr/bin/env node
/**
 * Lit toute la Base Adresse Nationale, département par département, et écrit
 * le magasin compact servi par la couche `addresses`.
 *
 * Usage : npm run ban:build [-- --only 01,2A] [-- --force]
 * La durée et le compte de chaque département sont imprimés ; un département
 * en échec est nommé, les autres continuent.
 */
import {
  BAN_DEPARTMENTS,
  buildBanStore,
  banStoreDir,
} from '../services/pipeline/atlas/france/banStore.mjs';

const args = process.argv.slice(2);
const onlyIndex = args.indexOf('--only');
const codes =
  onlyIndex >= 0 && args[onlyIndex + 1]
    ? args[onlyIndex + 1].split(',').map((code) => code.trim()).filter(Boolean)
    : BAN_DEPARTMENTS;
const force = args.includes('--force');
const started = Date.now();

const manifest = await buildBanStore({
  departments: codes,
  force,
  onDepartment(entry, skipped) {
    if (entry.error) {
      console.log(`${entry.code} échec : ${entry.error}`);
      return;
    }
    console.log(
      `${entry.code} ${skipped ? 'déjà lu' : `${entry.seconds}s`} : ${entry.count} adresses, ${entry.sansCoordonnee} sans coordonnée`,
    );
  },
});

console.log(
  JSON.stringify(
    {
      ok: manifest.failed.length === 0,
      store: banStoreDir(),
      departments: manifest.departments.length,
      count: manifest.count,
      sansCoordonnee: manifest.sansCoordonnee,
      failed: manifest.failed,
      bytes: manifest.bytes,
      seconds: Math.round((Date.now() - started) / 100) / 10,
      perDepartment: manifest.departments.map((entry) => ({
        code: entry.code,
        count: entry.count,
        sansCoordonnee: entry.sansCoordonnee,
        seconds: entry.seconds ?? null,
      })),
    },
    null,
    2,
  ),
);
