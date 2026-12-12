#!/usr/bin/env node
/**
 * Recense data.gouv.fr, une fois, par la famille CKAN.
 *
 * Le portail national n'est pas un CKAN : il est lu par son API v1, traduite
 * page par page au format `package_search`. Ce script ne télécharge aucune
 * ressource : une ressource est « qualifiée » quand son format et son URL
 * disent son type (géo, tabulaire, service, archive…), pas quand on l'a lue.
 *
 *   node scripts/datagouv-census.mjs [--pages=N] [--rows=1000]
 *
 * `--pages=0` lit toutes les pages. Le script écrit dans une base temporaire :
 * il ne touche pas l'état durable `.gev/` et ne prétend jamais avoir tout lu
 * quand un plafond l'arrête.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  closeCensus,
  openCensus,
  readSurvey,
  scanCensus,
} from '../services/pipeline/ckanCensus.mjs';

function argNumber(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  if (!found) return fallback;
  const value = Number(found.slice(prefix.length));
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

const PORTAL_ID = 'data-gouv-fr';
const pages = argNumber('pages', 2);
const rows = Math.max(1, Math.min(argNumber('rows', 1000), 1000));

const portal = readSurvey().find((entry) => entry.id === PORTAL_ID);
if (!portal) {
  console.error('portail data.gouv.fr absent du recensement');
  process.exit(1);
}

const file = path.join(os.tmpdir(), `sextant-datagouv-${process.pid}.sqlite`);
const db = openCensus({ file });
try {
  const scan = await scanCensus({
    db,
    survey: [portal],
    rows,
    maxPages: pages,
    concurrency: 1,
  });
  const state = db
    .prepare('SELECT announced, scanned, pages, status, error FROM census_portals WHERE id = ?')
    .get(PORTAL_ID);
  const datasets = db
    .prepare('SELECT licence, resources FROM census_datasets WHERE portal = ?')
    .all(PORTAL_ID);

  const resourcesByKind = {};
  const licenceCounts = {};
  let resourcesTotal = 0;
  let geoResources = 0;
  let datasetsWithGeo = 0;
  for (const row of datasets) {
    if (row.licence) licenceCounts[row.licence] = (licenceCounts[row.licence] || 0) + 1;
    let resources = [];
    try {
      resources = JSON.parse(row.resources);
    } catch {
      resources = [];
    }
    let withGeo = false;
    for (const resource of Array.isArray(resources) ? resources : []) {
      resourcesTotal += 1;
      const kind = resource.kind || 'other';
      resourcesByKind[kind] = (resourcesByKind[kind] || 0) + 1;
      if (resource.geo) {
        geoResources += 1;
        withGeo = true;
      }
    }
    if (withGeo) datasetsWithGeo += 1;
  }

  const announced = Number(state?.announced) || null;
  const read = datasets.length;
  const complete = announced !== null && read >= announced;
  const report = {
    portal: PORTAL_ID,
    base: portal.base,
    dialect: portal.dialect,
    readAt: new Date().toISOString(),
    rowsPerPage: rows,
    announced,
    pagesRead: Number(state?.pages) || scan.pages,
    datasetsRead: read,
    complete,
    stoppedEarly: !complete,
    reason:
      state?.error ||
      (complete
        ? null
        : `plafond de ${pages} page(s) atteint, ${read} jeu(x) lus sur ${announced ?? 'total inconnu'} annoncés`),
    status: state?.status || null,
    resourcesTotal,
    resourcesByKind: Object.fromEntries(
      Object.entries(resourcesByKind).sort((left, right) => right[1] - left[1]),
    ),
    datasetsWithGeo,
    geoResources,
    licenceCounts: Object.fromEntries(
      Object.entries(licenceCounts)
        .sort((left, right) => right[1] - left[1])
        .slice(0, 10),
    ),
    database: file,
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  closeCensus(db);
  try {
    fs.rmSync(file, { force: true });
    fs.rmSync(`${file}-wal`, { force: true });
    fs.rmSync(`${file}-shm`, { force: true });
  } catch {
    // La base temporaire reste lisible si le ménage échoue.
  }
}
