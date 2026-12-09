/**
 * Layer 3 — the import and enrichment use case.
 *
 * Reads a downloaded archive into the local book, then enriches the new rows.
 * It composes the import client, the AI client and the report; it owns the
 * rules (what counts as an import, whether enrichment runs).
 */
import { existsSync } from 'node:fs';
import { aiConfig } from '../../server/providers/ai.js';
import {
  classifyIndustriesWithAi,
  enrichCompaniesWithAi,
} from '../../services/starnet/agents/aiEnrich.js';
import { importArchive } from '../../services/starnet/agents/bulkImport.js';
import { progressStore } from './stores.mjs';

export function createImports({ values, manifest, report, archive }) {
  function reportEnrichment(id, result) {
    if (values['no-enrich']) return;
    if (!result.sample?.length) {
      report.nothingToEnrich({ id });
      return;
    }
    if (!result.enrichment) return;
    if (result.enrichment.ok)
      report.enriched({
        id,
        enriched: result.enrichment.enriched,
        model: result.enrichment.model,
      });
    else report.enrichmentSkipped({ id, reason: result.enrichment.reason });
  }

  async function importOne(store, data, id) {
    const record = data.files?.[id];
    if (!record?.path)
      return { id, ok: false, reason: 'aucun fichier téléchargé' };
    // The local copy may have been released once the register was archived.
    if (!existsSync(record.path)) {
      const restored = await archive.restoreIfArchived(id);
      if (!restored.ok)
        return {
          id,
          ok: false,
          reason: `archive non restituable — ${restored.reason}`,
        };
    }
    const loadId = `file:${id}:import`;
    const result = await importArchive({
      file: record.path,
      store,
      loadId,
      source: id,
      country: record.country || null,
      label: `${record.label || id} · import`,
    });
    if (!result.ok) {
      store.failLoad(loadId, result.reason);
      return { id, ok: false, reason: result.reason };
    }
    record.importedAt = new Date().toISOString();
    record.importedRows = result.written;
    manifest.save(data);
    const sample = result.sample || [];
    const enrichment =
      !values['no-enrich'] && sample.length
        ? await enrichCompaniesWithAi({ store, companies: sample })
        : null;
    return {
      id,
      ok: true,
      total: result.total,
      written: result.written,
      merged: result.merged || 0,
      sample,
      enrichment,
      tables: result.tables,
    };
  }

  /** Download → import → AI enrichment, each step reporting what it did. */
  async function autoImport(id, data) {
    if (values['no-import']) {
      report.importDisabled({ id });
      return;
    }
    const store = progressStore();
    if (!store) return;
    try {
      const result = await importOne(store, data, id);
      if (!result.ok) {
        report.importFailed({ id, reason: result.reason });
        return;
      }
      report.imported({
        id,
        written: result.written,
        total: result.total,
        merged: result.merged,
      });
      reportEnrichment(id, result);
    } finally {
      store.close();
    }
  }

  /** `import <id>`, or `import-all` / `import all`: every archive on disk. */
  async function importBulk(targetId) {
    const data = manifest.read();
    const ids =
      targetId && targetId !== 'all' ? [targetId] : Object.keys(data.files || {});
    if (!ids.length) {
      report.fail('aucun fichier téléchargé — lance `download <id>` d’abord');
      return false;
    }
    const store = progressStore();
    if (!store) {
      report.fail('base locale indisponible');
      return false;
    }
    try {
      const results = [];
      for (const id of ids) results.push(await importOne(store, data, id));
      if (values.json) {
        report.importResults(results);
      } else {
        for (const result of results) {
          report.importLine(result);
          if (result.ok) report.enrichmentOutcome(result);
        }
        const landed = results.filter((result) => result.ok);
        report.importSummary({
          landed: landed.length,
          total: results.length,
          rows: landed.reduce((sum, result) => sum + (result.written || 0), 0),
        });
      }
      return !results.some((result) => !result.ok);
    } finally {
      store.close();
    }
  }

  async function classifyIndustries(targetId) {
    if (!targetId) {
      report.fail('classify needs a source id (see `status`)');
      return false;
    }
    const store = progressStore();
    if (!store) {
      report.fail('base locale indisponible');
      return false;
    }
    try {
      if (values['dry-run']) {
        const pending = store.query(
          `SELECT industry, COUNT(*) AS count FROM companies
         WHERE source = ? AND industry IS NOT NULL AND (sector = 'other' OR sector IS NULL)
         GROUP BY industry ORDER BY count DESC LIMIT ?`,
          [targetId, Number(values.limit) || 40],
        );
        const config = aiConfig();
        report.classifyPreview({
          endpoint: `${config.baseUrl}/chat/completions`,
          model: config.model,
          provider: config.provider,
          keyConfigured: Boolean(config.key),
          industries: pending.length,
          total: pending.reduce((sum, row) => sum + row.count, 0),
          sample: pending.slice(0, 5),
        });
        return true;
      }
      const result = await classifyIndustriesWithAi({
        store,
        source: targetId,
        limit: Number(values.limit) || 40,
      });
      if (!result.ok) {
        report.fail(`${targetId}: ${result.reason}`);
        return false;
      }
      report.classified({
        id: targetId,
        industries: result.industries,
        updated: result.updated,
        model: result.model,
      });
      return true;
    } finally {
      store.close();
    }
  }

  return { autoImport, importOne, importBulk, classifyIndustries };
}
