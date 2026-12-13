/**
 * Le rapport du recensement, portail par portail.
 *
 * Un portail sans point n'est pas un silence : il devient une ligne avec son
 * compte de jeux examinés, sa sortie et, quand il a été refusé ou arrêté, la
 * raison datée que le recensement a écrite. Le même contenu s'écrit dans
 * `docs/COUCHES-INDISPONIBLES.md`, entre deux marqueurs, sans toucher au reste
 * du fichier.
 */
import fs from 'node:fs';
import path from 'node:path';
import { CKAN_PORTAL_SOURCE, openCensus } from './schema.mjs';

const SCREENED_NO_GEO = '%sans annonce géographique%';

/** Ce que la base dit d'un portail, sans relire aucun jeu. */
function tallyOf(db, portalId) {
  const row = db
    .prepare(`
      SELECT COUNT(*) AS datasets,
             SUM(CASE WHEN status <> 'pending' THEN 1 ELSE 0 END) AS examined,
             SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
             SUM(CASE WHEN status = 'connected' THEN 1 ELSE 0 END) AS connected,
             SUM(CASE WHEN status = 'unreadable' THEN 1 ELSE 0 END) AS unreadable,
             SUM(CASE WHEN status = 'no-location' THEN 1 ELSE 0 END) AS noLocation,
             SUM(CASE WHEN status = 'no-location' AND reason LIKE ? THEN 1 ELSE 0 END) AS screenedNoGeo,
             MAX(examined_at) AS lastExaminedAt
      FROM census_datasets WHERE portal = ?
    `)
    .get(SCREENED_NO_GEO, portalId);
  return {
    datasets: Number(row?.datasets) || 0,
    examined: Number(row?.examined) || 0,
    pending: Number(row?.pending) || 0,
    connected: Number(row?.connected) || 0,
    unreadable: Number(row?.unreadable) || 0,
    noLocation: Number(row?.noLocation) || 0,
    screenedNoGeo: Number(row?.screenedNoGeo) || 0,
    lastExaminedAt: row?.lastExaminedAt || null,
  };
}

/**
 * Le rapport complet. `atlas` (la sortie de `buildCensusAtlas`) donne les
 * points réellement publiés et le repli ; sans lui, la base suffit pour les
 * comptes, et la sortie se déduit des points lus.
 */
export function censusReport({ db = openCensus(), atlas = null } = {}) {
  const bySource = new Map(
    (Array.isArray(atlas?.sources) ? atlas.sources : []).map((source) => [
      source.sourceId,
      source,
    ]),
  );
  const portals = db.prepare(`SELECT * FROM census_portals ORDER BY id`).all();
  const out = [];
  for (const portal of portals) {
    const sourceId =
      CKAN_PORTAL_SOURCE[portal.id] ||
      `ckan-${String(portal.id).replace(/[^a-z0-9]+/gi, '-')}`;
    const tally = tallyOf(db, portal.id);
    const source = bySource.get(sourceId) || null;
    const storedPoints = Number(
      db
        .prepare(`
          SELECT COUNT(*) AS count FROM census_points p
          JOIN census_datasets d ON d.id = p.dataset_id
          WHERE d.portal = ? AND d.status = 'connected'
        `)
        .get(portal.id)?.count,
    ) || 0;
    const points = source ? Number(source.points) || 0 : storedPoints;
    const fallback = Boolean(source?.fallback);
    const scanStatus = String(portal.status || 'pending');
    // Un portail qui a dit non, ou qui a dépassé son budget, ne se raconte pas
    // comme « incomplet » : sa sortie est son refus, daté dans la fiche. S'il a
    // déjà lu des points, ils restent servis et la raison dit l'arrêt.
    const stopped =
      points > 0 && ['refused', 'error', 'budget'].includes(scanStatus);
    const outcome = fallback
      ? 'fallback'
      : points > 0
        ? 'points'
        : scanStatus === 'refused'
          ? 'refus'
          : scanStatus === 'error'
            ? 'panne'
            : scanStatus === 'budget'
              ? 'budget'
              : 'incomplet';
    const censusReason =
      source?.fallbackReason ||
      (tally.pending > 0
        ? `recensement incomplet : ${tally.pending} jeux encore en attente`
        : scanStatus !== 'complete'
          ? `recensement incomplet : portail en ${scanStatus}`
          : points > 0
            ? null
            : 'recensement complet, aucun point publié');
    const portalReason = portal.error ? String(portal.error) : null;
    out.push({
      id: portal.id,
      sourceId,
      label: portal.label,
      country: portal.country,
      scanStatus,
      announced: Number(portal.announced) || null,
      scanned: Number(portal.scanned) || 0,
      pages: Number(portal.pages) || 0,
      datasets: tally.datasets,
      examined: tally.examined,
      pending: tally.pending,
      connected: tally.connected,
      unreadable: tally.unreadable,
      screenedNoGeo: tally.screenedNoGeo,
      points,
      fallback,
      stopped,
      outcome,
      reason: portalReason || censusReason,
      reasonAt: portal.error_at || source?.coverage?.scannedAt || tally.lastExaminedAt || portal.updated_at || null,
      // La lecture réseau a son propre budget, et sa propre raison d'arrêt.
      readReason: portal.examine_error ? String(portal.examine_error) : null,
      readAt: portal.examine_read_at || null,
    });
  }
  const sum = (key) => out.reduce((total, row) => total + (Number(row[key]) || 0), 0);
  const totals = {
    portals: out.length,
    datasets: sum('datasets'),
    examined: sum('examined'),
    pending: sum('pending'),
    connected: sum('connected'),
    unreadable: sum('unreadable'),
    noLocation: sum('screenedNoGeo'),
    points: sum('points'),
    withPoints: out.filter((row) => row.outcome === 'points').length,
    withFallback: out.filter((row) => row.outcome === 'fallback').length,
    refused: out.filter((row) => row.outcome === 'refus').length,
    broken: out.filter((row) => row.outcome === 'panne').length,
    budgeted: out.filter((row) => row.outcome === 'budget').length,
  };
  return { ok: true, totals, portals: out };
}

function formatWhen(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 32);
  return date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

function outcomeLabel(row) {
  if (row.outcome === 'points')
    return `points (${row.points})${row.stopped ? ' · recensement arrêté' : ''}`;
  if (row.outcome === 'fallback') return 'repli pays';
  if (row.outcome === 'refus') return `refusé le ${formatWhen(row.reasonAt)}`;
  if (row.outcome === 'panne') return `en panne le ${formatWhen(row.reasonAt)}`;
  if (row.outcome === 'budget') return `budget atteint le ${formatWhen(row.reasonAt)}`;
  return `incomplet (${row.pending} en attente)`;
}

/** Un tableau markdown, prêt à coller dans le doc. */
export function censusReportMarkdown(report) {
  const lines = [
    '| portail | jeux | examinés | connectés | points | sortie |',
    '|---|---:|---:|---:|---:|---|',
  ];
  for (const row of report.portals)
    lines.push(
      `| \`${row.sourceId}\` | ${row.datasets.toLocaleString('fr-FR')} | ${row.examined.toLocaleString('fr-FR')} | ${row.connected.toLocaleString('fr-FR')} | ${row.points.toLocaleString('fr-FR')} | ${outcomeLabel(row)} |`,
    );
  const totals = report.totals;
  lines.push(
    '',
    `${totals.portals} portails · ${totals.datasets.toLocaleString('fr-FR')} jeux · ${totals.examined.toLocaleString('fr-FR')} examinés · ${totals.pending.toLocaleString('fr-FR')} en attente · ${totals.points.toLocaleString('fr-FR')} points · ${totals.withPoints} portails avec points · ${totals.withFallback} au repli pays · ${totals.refused} refusés · ${totals.broken} en panne.`,
  );
  // Chaque portail sans point garde sa raison et sa date : un silence serait
  // indiscernable d'un oubli.
  const withoutPoints = report.portals.filter((row) => row.outcome !== 'points');
  if (withoutPoints.length) {
    lines.push('', 'Les portails sans point, et leur raison :');
    for (const row of withoutPoints)
      lines.push(
        `- \`${row.sourceId}\` — ${outcomeLabel(row)} : ${row.reason ? String(row.reason).replace(/\s+/g, ' ').slice(0, 200) : 'aucune raison écrite'}`,
      );
  }
  const readStops = report.portals.filter((row) => row.readReason);
  if (readStops.length) {
    lines.push('', 'Les portails dont la lecture réseau s’est arrêtée sur son budget, et pourquoi :');
    for (const row of readStops)
      lines.push(
        `- \`${row.sourceId}\` — ${row.pending.toLocaleString('fr-FR')} jeux encore en attente : ${String(row.readReason).replace(/\s+/g, ' ').slice(0, 200)}`,
      );
  }
  const stopped = report.portals.filter((row) => row.stopped);
  if (stopped.length) {
    lines.push('', 'Les portails servis dont le recensement s’est arrêté, et pourquoi :');
    for (const row of stopped)
      lines.push(
        `- \`${row.sourceId}\` — ${row.points.toLocaleString('fr-FR')} points, ${outcomeLabel(row)} : ${row.reason ? String(row.reason).replace(/\s+/g, ' ').slice(0, 200) : 'aucune raison écrite'}`,
      );
  }
  return lines.join('\n');
}

/**
 * Remplace seulement le bloc entre les deux marqueurs. Sans marqueurs, rien
 * n'est écrit : le doc reste la main de son auteur.
 */
export function writeCensusReportMarkdown({
  db = openCensus(),
  atlas = null,
  docsPath = 'docs/COUCHES-INDISPONIBLES.md',
  start = '<!-- ckan-census:start -->',
  end = '<!-- ckan-census:end -->',
} = {}) {
  const target = path.resolve(docsPath);
  let text = '';
  try {
    text = fs.readFileSync(target, 'utf8');
  } catch (error) {
    return { ok: false, reason: `doc illisible : ${String(error?.message || error).slice(0, 160)}` };
  }
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0)
    return { ok: false, reason: `marqueurs ${start} / ${end} absents` };
  const report = censusReport({ db, atlas });
  const generatedAt = new Date().toISOString();
  const block = [
    start,
    '',
    `<!-- écrit par \`node scripts/ckan-census.mjs report --write-docs\` le ${generatedAt.slice(0, 10)} -->`,
    '',
    censusReportMarkdown(report),
    '',
    end,
  ].join('\n');
  const next = `${text.slice(0, from)}${block}${text.slice(to + end.length)}`;
  fs.writeFileSync(target, next);
  return { ok: true, written: target, bytes: Buffer.byteLength(next), report };
}
