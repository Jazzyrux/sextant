/**
 * Layer 5 — the command table.
 *
 * Maps one verb to one use case. It contains no rule, no I/O and no message;
 * it only decides which use case runs and which exit code follows.
 */
export async function runCommands({
  command,
  targetId,
  values,
  manifest,
  report,
  catalog,
  downloads,
  imports,
  archive,
  probe,
}) {
  switch (command) {
    case 'list':
    case 'catalog':
      catalog.list();
      return;
    case 'resolve': {
      const entry = downloads.entryOrFail(targetId);
      if (entry)
        try {
          report.resolved(await downloads.resolveEntry(entry));
        } catch (error) {
          report.fail(`${entry.id}: ${error.message}`);
        }
      return;
    }
    case 'download':
      await downloads.download(targetId);
      return;
    case 'import':
    case 'import-all':
      if (!(await imports.importBulk(targetId))) process.exitCode = 1;
      return;
    case 'classify':
      if (!(await imports.classifyIndustries(targetId))) process.exitCode = 1;
      return;
    case 'watch':
      if (!(await probe.watch())) process.exitCode = 1;
      return;
    case 'status':
      catalog.status();
      return;
    case 'restore': {
      const data = manifest.read();
      const ids = targetId ? [targetId] : Object.keys(data.files || {});
      if (!ids.length) {
        report.fail('aucun fichier au manifeste — lance `download <id>` d’abord');
        return;
      }
      const results = await archive.restoreAll(ids);
      report.restoreResults(results);
      if (results.some((result) => !result.ok)) process.exitCode = 1;
      return;
    }
    default:
      report.fail(`unknown command ${JSON.stringify(command)}`);
  }
}
