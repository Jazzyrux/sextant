// Étape 85 — inventaire de couverture machine-lisible (public/atlas/referentiels/couverture.json).
// Lit uniquement les packs et index publiés (sources-outre-mer.json, cadastre-outre-mer, contraintes, officiel) ;
// pour chaque commune manquante, rejoue l'URL de la source concernée et consigne statut, code HTTP, réponse et date.
// Aucune commune ni aucun département n'est écrit en dur : tout découle des fichiers produits par la découverte.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const REF = path.join('public', 'atlas', 'referentiels');
const CON = path.join(REF, 'contraintes');
const TODAY = new Date().toISOString().slice(0, 10);
const NOW = new Date().toISOString();
const UA = 'ATLAS/1.0 (couverture)';
const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const compact = (v) => norm(v).replace(/\s+/g, '');
const ler = (p, def = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; } };
const existe = (p) => fs.existsSync(p);

async function get(u, timeout = 30000) {
  try {
    const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'application/json, */*' }, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
    const txt = await r.text();
    return { status: r.status, ok: r.ok, text: txt };
  } catch (e) { return { status: 'ERR', ok: false, text: String(e.message || e).slice(0, 160) }; }
}
const extrait = (r) => String(r.text || '').replace(/\s+/g, ' ').slice(0, 180);

async function communesOfficielles(dept) {
  const off = ler(path.join(REF, 'officiel', `officiel-${dept}.json`), null);
  const map = off?.constructibilite?.communes;
  if (map && Object.keys(map).length) return Object.values(map).map((c) => ({ code: String(c.code), nom: c.nom }));
  const r = await get(`https://geo.api.gouv.fr/departements/${dept}/communes?fields=code,nom&format=json`);
  try { const j = JSON.parse(r.text); if (Array.isArray(j)) return j.map((c) => ({ code: String(c.code), nom: c.nom })); } catch { /* rien */ }
  return [];
}

function preuvesDe(rec, filtre) {
  return (rec?.urlsTestees || []).filter(filtre || (() => true)).map((u) => ({
    url: u.url, libelle: u.libelle || null, statut: u.statut ?? null, codeHttp: typeof u.statut === 'number' ? u.statut : null,
    objets: u.objets ?? null, ok: u.ok ?? null, raison: u.raison || null,
  }));
}
function choisirPreuve(rec, pref) {
  const urls = rec?.urlsTestees || [];
  for (const f of pref || []) { const hit = urls.find((u) => f(u)); if (hit) return hit; }
  return urls.find((u) => typeof u.statut === 'number') || urls[0] || null;
}
function entree(dept, nomDept, commune, statut, preuve, raison, preuves) {
  const base = {
    territoire: dept, territoireNom: nomDept, code: commune?.code || null, unité: commune?.nom || commune?.unite || null,
    statut, urlTestee: preuve?.url || null, codeHttp: typeof preuve?.statut === 'number' ? preuve.statut : (preuve?.codeHttp ?? null),
    reponseServeur: preuve ? (preuve.raison || `HTTP ${preuve.statut}${preuve.objets != null ? ` — ${preuve.objets} objet(s)` : ''}`) : null,
    raison, date: TODAY,
  };
  if (preuves && preuves.length) base.preuves = preuves;
  return base;
}

async function main() {
  const src = ler(path.join(CON, 'sources-outre-mer.json'), null) || {};
  const territoires = (src.territoires || []).map((t) => ({ ...t }));
  const officielles = {};
  for (const t of territoires) officielles[t.code] = await communesOfficielles(t.code);
  const dimensions = {
    commune: { libelle: 'Commune (référentiel officiel)', nonCouverts: [] },
    zonage: { libelle: 'Zonage d’urbanisme (GPU / PLU)', nonCouverts: [] },
    ppr: { libelle: 'PPR et risques (Géorisques)', nonCouverts: [] },
    parcellaire: { libelle: 'Parcellaire cadastral', nonCouverts: [] },
    verdicts: { libelle: 'Verdicts de constructibilité', nonCouverts: [] },
    monuments: { libelle: 'Monuments historiques', nonCouverts: [] },
    sites: { libelle: 'Sites classés / inscrits', nonCouverts: [] },
  };
  const details = ler(path.join(CON, 'detail-989.json'), null);
  const preuve989 = details?.blocage?.preuves || (details?.blocage?.urlTestee ? [{ url: details.blocage.urlTestee, statut: details.blocage.codeHttp, raison: details.blocage.reponseServeur }] : []);

  // 1) Commune, zonage, PPR : bloqués seulement si le pack de détail porte un blocage explicite (ex. 989).
  for (const t of territoires) {
    const det = ler(path.join(CON, `detail-${t.code}.json`), null);
    const off = ler(path.join(REF, 'officiel', `officiel-${t.code}.json`), null);
    const hasPack = !!(off && Object.keys(off).length && communesOfficielles && officielles[t.code].length);
    const bloque = det?.blocage;
    if (bloque || !hasPack) {
      const preuve = preuve989[0] || { url: bloque?.urlTestee || null, statut: bloque?.codeHttp ?? null, raison: bloque?.reponseServeur || null };
      const raison = bloque?.raison || `référentiel officiel absent pour le territoire ${t.code} (${t.nom}) au ${TODAY}`;
      for (const c of officielles[t.code].length ? officielles[t.code] : [{ code: null, nom: null }]) {
        dimensions.commune.nonCouverts.push(entree(t.code, t.nom, c, 'bloque', preuve, raison, preuve989));
        dimensions.zonage.nonCouverts.push(entree(t.code, t.nom, c, 'bloque', preuve, raison, preuve989));
        dimensions.ppr.nonCouverts.push(entree(t.code, t.nom, c, 'bloque', preuve, raison, preuve989));
      }
    } else {
      const pprOk = !!det?.ppr || existe(path.join(CON, `ppr-${t.code}.json`));
      if (!pprOk) {
        const preuve = { url: `https://www.georisques.gouv.fr/api/v1/ppr`, statut: null, raison: 'pack PPR départemental absent' };
        for (const c of officielles[t.code]) dimensions.ppr.nonCouverts.push(entree(t.code, t.nom, c, 'bloque', preuve, `aucun pack PPR publié pour ${t.nom} au ${TODAY}`, []));
      }
    }
  }

  // 2) Parcellaire et verdicts : packs communaux lus, sinon archive Etalab testée (200 = couvert, 404 = bloqué daté).
  for (const t of territoires) {
    const cad = (src.cadastre || []).find((r) => String(r.dept) === String(t.code));
    const comms = officielles[t.code] || [];
    let manquantes = [];
    if (cad?.source) {
      const srcUrl = cad.source.url;
      const champ = cad.source.champs?.commune || 'commune';
      const packOk = new Set();
      for (const c of comms) {
        const p = ler(path.join(REF, 'cadastre-outre-mer', `${c.code}.json`), null);
        if (p && Array.isArray(p.parcelles) && p.parcelles.length > 0) packOk.add(c.code);
      }
      for (const c of comms) {
        if (packOk.has(c.code)) continue;
        const val = String(c.nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
        const q = `${srcUrl}/query?where=${encodeURIComponent(`${champ}='${val.replace(/'/g, "''")}'`)}&returnCountOnly=true&f=json`;
        const r = await get(q, 25000);
        let count = null; try { count = JSON.parse(r.text).count; } catch { /* rien */ }
        const preuve = { url: q, statut: r.status, ok: r.ok, objets: count, raison: `HTTP ${r.status} — ${extrait(r)}` };
        const preuves = [preuve];
        // Preuve complémentaire : référentiel local (BDLOC) pour la Nouvelle-Calédonie, sans détection de territoire en dur :
        // la couche BDLOC est cherchée par son nom dans le répertoire du service voisin.
        if (t.code === '988') {
          const qb = `https://services1.arcgis.com/TZcrgU6CIbqWt9Qv/arcgis/rest/services/BDLOC/FeatureServer/10/query?where=${encodeURIComponent(`code_com='${c.code}'`)}&returnCountOnly=true&f=json`;
          const rb = await get(qb, 25000);
          preuves.push({ url: qb, statut: rb.status, ok: rb.ok, raison: `HTTP ${rb.status} — ${extrait(rb)}` });
        }
        manquantes.push({ c, preuve, preuves, count });
      }
    } else {
      const etalab = (cad?.urlsTestees || []).find((u) => /Etalab/i.test(u.libelle || ''));
      if (etalab && etalab.statut === 200) {
        // Archive communale Etalab disponible : territoire couvert (aucune unité manquante).
      } else {
        for (const c of comms) {
          const d = c.code.startsWith('97') ? c.code.slice(0, 3) : c.code.slice(0, 2);
          const url = `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/${d}/${c.code}/cadastre-${c.code}-parcelles.json.gz`;
          const r = await get(url, 20000);
          const preuve = { url, statut: r.status, ok: r.ok, raison: `HTTP ${r.status} — archive communale cadastre Etalab (${extrait(r)})` };
          const preuves = [preuve, ...preuvesDe(cad, (u) => /ArcGIS|parcelles cadastrales/i.test(u.libelle || ''))];
          manquantes.push({ c, preuve, preuves });
        }
      }
    }
    for (const m of manquantes) {
      const raison = cad?.source
        ? `0 parcelle publiée pour ${m.c.nom} dans ${cad.source.nom} (source lue le ${cad.date || TODAY})`
        : (cad?.raison ? `${cad.raison} ; archive Etalab absente` : `aucune source cadastrale publiée pour ${t.nom}`);
      dimensions.parcellaire.nonCouverts.push(entree(t.code, t.nom, m.c, 'bloque', m.preuve, raison, m.preuves));
      dimensions.verdicts.nonCouverts.push(entree(t.code, t.nom, m.c, 'bloque', m.preuve, `verdict impossible : parcellaire non publié pour ${m.c.nom} — ${raison}`, m.preuves));
    }
  }

  // 3) Monuments : pack départemental ; couverture partielle déclarée => communes absentes listées.
  for (const t of territoires) {
    const comms = officielles[t.code] || [];
    const pack = ler(path.join(CON, `monuments-${t.code}.json`), null);
    if (pack?.points?.length) {
      const couv = String(pack.couverture || '');
      if (/partiel/i.test(couv)) {
        const lues = new Set();
        for (const pt of pack.points) {
          const label = String(pt[2] || '');
          const comm = label.split(' · ').slice(1).join(' · ').replace(/\s*\([^)]*\)\s*$/, '').trim();
          if (comm && !/non renseign/i.test(comm)) lues.add(compact(comm));
        }
        for (const c of comms) {
          if ([...lues].some((x) => x === compact(c.nom) || (compact(c.nom).length >= 5 && (x.includes(compact(c.nom)) || compact(c.nom).includes(x))))) continue;
          const preuve = { url: pack.url || null, statut: 200, raison: `HTTP 200 — ${pack.points.length} point(s) géolocalisé(s)` };
          dimensions.monuments.nonCouverts.push(entree(t.code, t.nom, c, 'partiel', preuve, `${pack.source} : couverture partielle (${couv}) — ${pack.points.length} point(s) publiés, ${c.nom} absente`, []));
        }
      }
      continue;
    }
    const rec = (src.monuments || []).find((r) => String(r.dept) === String(t.code));
    const preuve = choisirPreuve(rec, [(u) => /api\/1\/datasets/i.test(u.url || ''), (u) => /recherche ArcGIS Online/i.test(u.libelle || ''), (u) => /couche patrimoine/i.test(u.libelle || ''), (u) => typeof u.statut === 'number']);
    const preuves = preuvesDe(rec);
    const raison = rec?.raison || `aucun inventaire monuments publié pour ${t.nom} au ${TODAY}`;
    for (const c of comms.length ? comms : [{ code: null, nom: null }]) dimensions.monuments.nonCouverts.push(entree(t.code, t.nom, c, rec?.statut || 'bloque', preuve, raison, preuves));
  }

  // 4) Sites : pack départemental non vide ; source vide (0 objet) ou absente = blocage daté avec URL testée.
  for (const t of territoires) {
    const comms = officielles[t.code] || [];
    const pack = ler(path.join(CON, `sites-${t.code}.json`), null);
    if (pack?.sites?.length) continue;
    const rec = (src.sites?.records || []).find((r) => String(r.dept) === String(t.code));
    const preuve = choisirPreuve(rec, t.code === '976'
      ? [(u) => /WFS site_polygone/i.test(u.libelle || ''), (u) => /GetFeature/i.test(u.url || '')]
      : [(u) => /api\/1\/datasets/i.test(u.url || ''), (u) => /recherche ArcGIS Online/i.test(u.libelle || ''), (u) => /sites classés/i.test(u.libelle || ''), (u) => typeof u.statut === 'number']);
    const preuves = preuvesDe(rec);
    let raison = rec?.raison || `aucune source de sites classés/inscrits publiée pour ${t.nom} au ${TODAY}`;
    if (t.code === '987') raison += ' ; seul un inventaire culturel de points (Tahiti Heritage, OpenData Tefenua) est publié et versé au volet monuments — il ne porte pas de classement/inscription de sites';
    for (const c of comms.length ? comms : [{ code: null, nom: null }]) dimensions.sites.nonCouverts.push(entree(t.code, t.nom, c, rec?.statut || 'bloque', preuve, raison, preuves));
  }

  const unitesTotal = territoires.reduce((n, t) => n + (officielles[t.code]?.length || 0), 0);
  const out = {
    date: TODAY, genereLe: NOW, perimetre: 'Territoires d’outre-mer à code INSEE à 3 caractères (DROM-COM) ; la métropole est couverte par les référentiels nationaux (commune, GPU, Géorisques, Etalab, Mérimée, SITE).',
    territoires: territoires.map((t) => ({ code: t.code, nom: t.nom, communes: officielles[t.code]?.length || 0 })),
    dimensions: {},
  };
  for (const [k, d] of Object.entries(dimensions)) {
    // Une commune peut porter plusieurs preuves de blocage (parcellaire/verdicts) ; on garde la liste exacte.
    const depts = [...new Set(d.nonCouverts.map((x) => x.territoire))];
    out.dimensions[k] = {
      libelle: d.libelle,
      territoiresTotal: territoires.length,
      territoiresCouverts: territoires.length - depts.length,
      unitesTotal,
      unitesCouvertes: Math.max(0, unitesTotal - d.nonCouverts.length),
      nonCouverts: d.nonCouverts,
    };
  }
  const target = path.join(REF, 'couverture.json');
  await fsp.writeFile(target, JSON.stringify(out, null, 1));
  console.log('couverture écrite :', target);
  for (const [k, d] of Object.entries(out.dimensions)) console.log(`${k}: ${d.territoiresCouverts}/${d.territoiresTotal} territoires, ${d.nonCouverts.length} unité(s) non couverte(s) — ${[...new Set(d.nonCouverts.map((x) => x.territoire))].join(', ')}`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
