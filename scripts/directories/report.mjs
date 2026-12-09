/**
 * Layer 4 — the terminal surface.
 *
 * Every string this command prints lives here. The use cases hand it facts;
 * it decides the text, the stream and the exit code. It knows no rule.
 */
export function createReporter({ json = false, out = console.log, err = console.error } = {}) {
  const say = (line) => out(line);

  const reporter = {
    fail(message) {
      err(`directories: ${message}`);
      process.exitCode = 1;
      return null;
    },

    catalog({ coverage, directories, blocked }) {
      if (json) return say(JSON.stringify({ coverage, directories, blocked }, null, 2));
      say(
        `${coverage.total} annuaires téléchargeables · ${coverage.countriesCount} pays · ${coverage.direct} directs · ${coverage.blocked} bloqués`,
      );
      for (const entry of directories) {
        say(
          `${entry.id.padEnd(22)} ${entry.access.padEnd(6)} ${entry.country.padEnd(5)} ${entry.label} — ${entry.format}`,
        );
      }
      say(
        '\nTélécharger : node scripts/directories.mjs download <id> [--max-bytes=…] [--url=…]',
      );
      say(
        'Restaurer  : node scripts/directories.mjs restore <id>  (sans id : tout le manifeste)',
      );
    },

    status({ manifestPath, files, rows }) {
      if (json) return say(JSON.stringify({ manifest: manifestPath, files }, null, 2));
      if (!rows.length) return say(`Aucun fichier téléchargé (${manifestPath}).`);
      for (const row of rows)
        say(
          `${row.id.padEnd(22)} ${row.size.padEnd(10)} ${row.sha256?.slice(0, 12) || '—'}  ${row.path}`,
        );
    },

    resolved(payload) {
      say(JSON.stringify(payload, null, 2));
    },

    archiveDisabled({ id, localOnly }) {
      say(
        `${id}: archivage désactivé (${localOnly ? 'mode local' : 'bucket R2 non configuré'}) — fichier local conservé`,
      );
    },
    archiveIgnored({ id, reason }) {
      say(`${id}: archivage ignoré — ${reason}`);
    },
    archiveUpToDate({ id, key }) {
      say(`${id}: archive distante déjà à jour (${key})`);
    },
    archived({ id, bytes, key }) {
      say(`${id}: archivé ${bytes} → ${key}`);
    },
    archiveEvicted({ id }) {
      say(
        `${id}: copie locale libérée — node scripts/directories.mjs restore ${id} la ramène`,
      );
    },
    archiveFailed({ id, message }) {
      say(`${id}: archivage impossible — ${message}; fichier local conservé`);
    },
    restored({ id, bytes, file }) {
      say(`${id}: restauré ${bytes} → ${file}`);
    },
    cacheHit({ id, bytes, hours }) {
      say(`${id}: déjà en cache local (${bytes}, ${hours} h) — aucun téléchargement`);
    },
    unchanged({ id }) {
      say(`${id}: inchangé sur le serveur (304) — fichier local réutilisé`);
    },
    downloaded({ id, bytes, destination, digest }) {
      say(`${id}: ${bytes} → ${destination} (sha256 ${digest}…)`);
    },
    importDisabled({ id }) {
      say(`${id}: import automatique désactivé (--no-import)`);
    },
    importFailed({ id, reason }) {
      say(`${id}: import automatique impossible — ${reason}`);
    },
    imported({ id, written, total, merged }) {
      say(
        `${id}: ${written}/${total} lignes importées automatiquement${merged ? ` · ${merged} rapprochée(s)` : ''}`,
      );
    },
    nothingToEnrich({ id }) {
      say(`${id}: aucune fiche nouvelle à enrichir`);
    },
    enriched({ id, enriched, model }) {
      say(`${id}: ${enriched} fiche(s) enrichie(s) par ${model}`);
    },
    enrichmentSkipped({ id, reason }) {
      say(`${id}: enrichissement IA ignoré — ${reason}`);
    },
    importResults(results) {
      if (json) say(JSON.stringify(results, null, 2));
    },
    importLine(result) {
      say(
        result.ok
          ? `${result.id}: ${result.written}/${result.total} lignes (${result.tables.join(', ')})${
              result.merged ? ` · ${result.merged} rapprochée(s)` : ''
            }`
          : `${result.id}: échec — ${result.reason}`,
      );
    },
    importSummary({ landed, total, rows }) {
      say(`${landed}/${total} archive(s) importée(s) · ${rows} entreprises`);
    },
    enrichmentOutcome(result) {
      if (!result.sample?.length) return reporter.nothingToEnrich({ id: result.id });
      if (!result.enrichment) return;
      if (result.enrichment.ok)
        return reporter.enriched({
          id: result.id,
          enriched: result.enrichment.enriched,
          model: result.enrichment.model,
        });
      reporter.enrichmentSkipped({
        id: result.id,
        reason: result.enrichment.reason,
      });
    },
    classifyPreview(payload) {
      say(JSON.stringify(payload, null, 2));
    },
    classified({ id, industries, updated, model }) {
      say(
        `${id}: ${industries} activité(s) classée(s), ${updated} fiche(s) mises à jour par ${model}`,
      );
    },
    watchReport({ report, reportPath }) {
      if (json) return say(JSON.stringify(report, null, 2));
      say(
        `${report.reachable}/${report.total} annuaires joignables · rapport ${reportPath}`,
      );
      for (const result of report.results.filter((candidate) => !candidate.ok))
        say(`  ✖ ${result.id}: ${result.error || `HTTP ${result.status}`}`);
      for (const result of report.results.filter((candidate) => candidate.latest))
        say(
          `  ↻ ${result.id}: ${result.latest.date || result.latest.month} (${result.latest.url})`,
        );
    },
    restoreError({ id, reason }) {
      err(`directories: ${id}: ${reason}`);
    },
    alreadyPresent({ id }) {
      say(`${id}: déjà présent — rien à faire`);
    },
    restoreResults(results) {
      if (json) say(JSON.stringify(results, null, 2));
    },
  };

  return reporter;
}
