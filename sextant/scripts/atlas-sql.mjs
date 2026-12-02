#!/usr/bin/env node
/**
 * Outil d'intégration SQLite de l'atlas CKAN.
 *
 *   node scripts/atlas-sql.mjs ingest [--db .gev/pipeline/atlas.sqlite] [--force]
 *   node scripts/atlas-sql.mjs status [--db …]
 *   node scripts/atlas-sql.mjs query --layer basel-waste --limit 5
 *
 * `ingest` lit les snapshots mesurés (les mêmes que /api/pipeline/atlas et
 * l'outil MCP pipeline_atlas), pas les portails : rejouer la découverte n'est
 * jamais nécessaire pour remplir la base. Le tracé interroge ensuite SQLite via
 * /api/pipeline/atlas/<id>/points?limit=50000 ou l'outil MCP pipeline_sqlite.
 */
import { parseArgs } from 'node:util';

import {
  ATLAS_SQL_DEFAULT_FILE,
  atlasSqlStatus,
  ingestAtlasToSql,
  queryAtlasSql,
} from '../services/pipeline/atlasSql.mjs';
import { loadAtlasSnapshot } from '../services/pipeline/atlas.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    db: { type: 'string', default: ATLAS_SQL_DEFAULT_FILE },
    layer: { type: 'string' },
    country: { type: 'string' },
    theme: { type: 'string' },
    category: { type: 'string' },
    bbox: { type: 'string' },
    limit: { type: 'string', default: '5000' },
    offset: { type: 'string', default: '0' },
    force: { type: 'boolean', default: false },
  },
});

const action = positionals[0] || 'status';
const print = (value) => console.log(JSON.stringify(value, null, 2));

try {
  if (action === 'ingest') {
    const result = await ingestAtlasToSql({
      file: values.db,
      loadSnapshot: values.force
        ? (id) => loadAtlasSnapshot(id, { force: true })
        : loadAtlasSnapshot,
      onProgress: (id, points) =>
        console.error(`[atlas-sql] ${id} → ${points} points`),
    });
    print(result);
  } else if (action === 'status') {
    print(atlasSqlStatus({ file: values.db }));
  } else if (action === 'query') {
    if (!values.layer) throw new Error('--layer requis');
    const result = queryAtlasSql({
      file: values.db,
      layerId: values.layer,
      country: values.country || null,
      theme: values.theme || null,
      category: values.category || null,
      bbox: values.bbox
        ? values.bbox.split(',').map((part) => Number(part.trim()))
        : null,
      limit: Number(values.limit),
      offset: Number(values.offset),
    });
    if (!result)
      throw new Error(
        `couche absente de ${values.db} : lancez d'abord « ingest »`,
      );
    print(result);
  } else {
    throw new Error(`action inconnue : ${action} (ingest|status|query)`);
  }
} catch (error) {
  console.error(`[atlas-sql] ${error?.message || error}`);
  process.exitCode = 1;
}
