#!/usr/bin/env node
/**
 * Initialise le dossier de données du hub, hors du dépôt applicatif.
 *
 * Il n'écrit que ce qui manque : un registre de connexions (SQLite déclarées si
 * les fichiers existent, plus les services HTTP amont) et un catalogue de
 * couches vide. Aucune source, aucun pays, aucun chiffre : ces fichiers se
 * remplissent ensuite à la main ou par un import de catalogue.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DATA_DIR = resolve(
  process.env.HUB_DATA_DIR || process.env.SEXTANT_HUB_DIR || 'D:/sextant-hub',
);
const DB_DIR = resolve(process.env.SEXTANT_DB_DIR || 'D:/sextant-db');
const PIPELINE_URL = process.env.SEXTANT_PIPELINE_URL || 'http://127.0.0.1:4190';
const STARNET_URL = process.env.SEXTANT_STARNET_URL || 'http://127.0.0.1:4180';

mkdirSync(join(DATA_DIR, 'snapshots'), { recursive: true });
mkdirSync(join(DATA_DIR, 'layers'), { recursive: true });

const writeIfMissing = (name, value) => {
  const file = join(DATA_DIR, name);
  if (existsSync(file)) {
    console.log(`conservé : ${file}`);
    return file;
  }
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  console.log(`écrit : ${file}`);
  return file;
};

// Le carnet migré vit dans PostgreSQL : sa connexion est déclarée quand son URL
// est fournie, pour qu'une installation neuve n'ait pas à éditer le code.
const postgresDatabases = process.env.HUB_POSTGRES_URL
  ? [
      {
        id: 'business-pg',
        label: 'Carnet — PostgreSQL (source de vérité)',
        kind: 'postgres',
        urlEnv: 'HUB_POSTGRES_URL',
        entity: 'companies',
        sourceColumn: 'source',
        note: 'Carnet migré ; lu par le hub, jamais en écriture.',
      },
    ]
  : [];

const databases = [
  ...postgresDatabases,
  {
    id: 'census',
    label: 'Recensement — chaque registre tel qu’importé',
    kind: 'sqlite',
    path: join(DB_DIR, 'census.sqlite'),
    entity: 'companies',
    sourceColumn: 'source',
    readOnly: true,
    note: 'Lignes brutes par source ; aucun rapprochement.',
  },
  {
    id: 'business',
    label: 'Carnet — livres de travail des agents',
    kind: 'sqlite',
    path: join(DB_DIR, 'business.sqlite'),
    entity: 'companies',
    sourceColumn: 'source',
    readOnly: true,
    note: 'Après rapprochement et enrichissement.',
  },
].filter((connection) => existsSync(connection.path));

const connections = [
  ...databases,
  {
    id: 'pipeline',
    label: 'Pipeline — couches et points calculés',
    kind: 'http',
    baseUrl: PIPELINE_URL,
    health: '/health',
    note: 'Service de calcul ; le hub ne fait que relayer ses couches.',
  },
  {
    id: 'starnet',
    label: 'StarNet — agents de collecte et intel',
    kind: 'http',
    baseUrl: STARNET_URL,
    health: '/health',
    note: 'Agents, production et état des bureaux.',
  },
];

writeIfMissing('connections.json', {
  schemaVersion: 1,
  updated: new Date().toISOString(),
  connections,
});

writeIfMissing('sources.json', {
  schemaVersion: 1,
  updated: new Date().toISOString(),
  sources: [],
});

writeIfMissing('layers.json', {
  schemaVersion: 1,
  updated: new Date().toISOString(),
  layers: [
    {
      id: 'pipeline-layers',
      label: 'Couches publiées par le pipeline',
      kind: 'http',
      connection: 'pipeline',
      path: '/api/pipeline/layers',
      licence: 'interne',
      note: 'Le hub relaie le catalogue ; la couche reste calculée en amont.',
    },
    {
      id: 'business-points',
      label: 'Entreprises géolocalisées (carnet)',
      kind: 'sql',
      connection: 'business',
      sql: 'SELECT id, name, country, status, lat, lon FROM companies WHERE lat IS NOT NULL AND lon IS NOT NULL LIMIT 5000',
      licence: 'selon sources',
      note: 'Couche déclarée en SQL : aucun code ne connaît son contenu.',
    },
    {
      id: 'entreprises-monde',
      label: 'Entreprises — tous les pays présents en base',
      kind: 'sql',
      connection: 'census',
      format: 'geojson',
      point: { lat: 'lat', lon: 'lon', address: 'address', city: 'city', country: 'country' },
      filters: ['country', 'source', 'sector', 'status'],
      search: ['name'],
      pageSize: 2000,
      maxPageSize: 20000,
      sql: 'SELECT id, source, source_id, name, legal_name, country, region, city, postal_code, address, sector, subsector, status, website, employees, revenue, revenue_currency, lat, lon FROM companies',
      licence: 'selon sources',
      note: 'Couche mondiale : chaque ligne est posée à sa coordonnée, sinon au centre mesuré de sa ville, sinon à celui de son pays ; le point porte sa précision. `?format=rows` rend le même extrait en tableau. Aucune liste de pays n’est écrite ici.',
    },
  ],
});

const read = (name) => JSON.parse(readFileSync(join(DATA_DIR, name), 'utf8'));
console.log(
  `hub prêt : ${read('connections.json').connections.length} connexions · ${read('sources.json').sources.length} sources · ${read('layers.json').layers.length} couches`,
);
