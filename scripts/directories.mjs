#!/usr/bin/env node
/**
 * Bulk company-directory collector — façade.
 *
 *   node scripts/directories.mjs list
 *   node scripts/directories.mjs resolve companieshouse
 *   node scripts/directories.mjs download companieshouse --max-bytes=600000000
 *   node scripts/directories.mjs restore companieshouse
 *   node scripts/directories.mjs watch --fail-on-error
 *   node scripts/directories.mjs status
 *
 * A download is an explicit act: the default cap is 512 MiB, the destination is
 * `.gev/directories/` (never committed), and every file is written to a `.part`
 * then renamed, with its size and SHA-256 recorded in a manifest. The script
 * never follows a non-https URL, never sends a credential, and stops a response
 * that exceeds the cap instead of filling the disk.
 *
 * This file only assembles the layers and exposes the command. The layers live
 * under `scripts/directories/`: options (4), report (4), manifest and remote
 * and sink (1), format (2), archive and downloads and imports and probe and
 * catalog (3), commands (5).
 */
import { createArchive } from './directories/archive.mjs';
import { createCatalog } from './directories/catalog.mjs';
import { runCommands } from './directories/commands.mjs';
import { createDownloads } from './directories/downloads.mjs';
import { createImports } from './directories/imports.mjs';
import { createManifestStore } from './directories/manifest.mjs';
import { parseCli } from './directories/options.mjs';
import { createProbe } from './directories/probe.mjs';
import { requestArchive } from './directories/remote.mjs';
import { createReporter } from './directories/report.mjs';
import { archivePolicy } from './directories/settings.mjs';

const cli = parseCli();
const report = createReporter({ json: cli.values.json });
const manifest = createManifestStore(cli.manifestPath);
// The archive policy is resolved once. Without a complete bucket this is the
// local-only behaviour every install already has: the file stays on disk.
const archive = createArchive({ manifest, report, settings: archivePolicy() });
const imports = createImports({
  values: cli.values,
  manifest,
  report,
  archive,
});
const downloads = createDownloads({
  values: cli.values,
  root: cli.root,
  manifest,
  report,
  archive,
  imports,
  requestArchive,
});
const probe = createProbe({
  values: cli.values,
  report,
  root: cli.root,
  watchPath: cli.watchPath,
  requestArchive,
});
const catalog = createCatalog({
  manifest,
  report,
  manifestPath: cli.manifestPath,
});

await runCommands({
  ...cli,
  report,
  manifest,
  catalog,
  downloads,
  imports,
  archive,
  probe,
});
