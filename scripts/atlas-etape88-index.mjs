// Étape 88 — index léger par département, dérivé des packs de détail précalculés.
// La requête normale ne lit plus les packs lourds (detail-XX.json, ppr-XX.json) : elle lit cet index
// (sources, dates, couvertures) et, pour une commune précalculée, son pack dossier compact.
// Zéro hardcode : départements découverts dans les fichiers présents.
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'public/atlas/referentiels/contraintes';
const TODAY = new Date().toISOString().slice(0, 10);
const files = fs.readdirSync(OUT);
const depts = new Set();
for (const f of files) {
  const m = f.match(/^(?:detail|ppr|sites|monuments)-(.+)\.json$/);
  if (m) depts.add(m[1]);
}
const read = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const index = [];
for (const d of [...depts].sort()) {
  const detail = read(path.join(OUT, `detail-${d}.json`));
  const ppr = detail?.ppr || read(path.join(OUT, `ppr-${d}.json`));
  const sites = detail?.sites || read(path.join(OUT, `sites-${d}.json`));
  const monuments = detail?.monuments || read(path.join(OUT, `monuments-${d}.json`));
  const pprOk = !!ppr?.ok;
  const risques = [...new Set((ppr?.features || []).map((f) => f.risque).filter(Boolean))];
  const siteList = sites?.sites || [];
  const out = {
    schema: 'atlas-index-contraintes-v88',
    dept: d,
    date: detail?.date || TODAY,
    source: 'Index léger dérivé des packs de détail précalculés (PPR, sites, monuments)',
    ppr: pprOk ? {
      lu: true, ok: true, source: ppr.source?.nom || 'Packs PPR précalculés (source Géorisques)', url: ppr.source?.url || null,
      couche: (ppr.layers || []).join(', '), couchesDecouvertes: ppr.layers || [], count: ppr.count ?? (ppr.features || []).length,
      communes: new Set((ppr.features || []).map((f) => f.codeCommune).filter(Boolean)).size,
      risques, date: ppr.date || String(ppr.fetchedAt || TODAY).slice(0, 10), recupereLe: ppr.fetchedAt || null,
      nextPass: ppr.nextPass || null, chemin: `/atlas/referentiels/contraintes/ppr-${d}.json`,
    } : { lu: false, ok: false, raison: ppr?.raison || `département ${d} absent du pack PPR précalculé`, nextPass: ppr?.nextPass || null, url: null, date: TODAY, chemin: `/atlas/referentiels/contraintes/ppr-${d}.json` },
    monuments: monuments ? { present: true, source: monuments.source || 'Base Mérimée (POP, ministère de la Culture)', date: monuments.readAt || monuments.writtenAt || null, points: (monuments.points || []).length, couverture: monuments.couverture || null, url: monuments.url || null, chemin: `/atlas/referentiels/contraintes/monuments-${d}.json` } : { present: false, chemin: `/atlas/referentiels/contraintes/monuments-${d}.json` },
    sites: sites ? {
      present: true, source: sites.source || 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', date: sites.readAt || null,
      total: siteList.length, perimetres: siteList.filter((x) => Array.isArray(x.rings) && x.rings.length).length,
      echantillon: siteList.slice(0, 25).map((s) => ({ nom: s.libelle || s.code || 'site', code: s.code || null, date: s.date || sites.readAt || TODAY, sourceUrl: s.url || null, dataset: s.source || null, protection: s.protection || null, perimetre: Array.isArray(s.rings) && s.rings.length > 0, sommets: (s.rings || []).reduce((n, r) => n + r.length, 0) })),
      chemin: `/atlas/referentiels/contraintes/sites-${d}.json`,
    } : { present: false, chemin: `/atlas/referentiels/contraintes/sites-${d}.json` },
  };
  fs.writeFileSync(path.join(OUT, `index-${d}.json`), JSON.stringify(out));
  index.push({ dept: d, ppr: pprOk, monuments: !!monuments, sites: !!sites, bytes: fs.statSync(path.join(OUT, `index-${d}.json`)).size });
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ schema: 'atlas-index-contraintes-v88', date: TODAY, depts: index }, null, 1));
console.log(JSON.stringify({ date: TODAY, depts: index.length, index: 'public/atlas/referentiels/contraintes/index.json' }));
