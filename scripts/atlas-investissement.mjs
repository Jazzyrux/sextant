// Étape 80 — décision d'investissement sur trois tours : terrain, chiffrage réel, fait nouveau.
// Les sources sont découvertes via data.gouv.fr (DVF géolocalisées, taxe foncière) et les
// hypothèses sont explicitement marquées [H]. Le dossier est conservé dans R2 (AI_SESSIONS).
import { repondreConstructibilite, effacerCacheConstructibilite } from './atlas-constructibilite.mjs';

const DATA_GOUV = 'https://www.data.gouv.fr/api/1/datasets/';
const TABULAR = 'https://tabular-api.data.gouv.fr/api/resources/';
const todayIso = () => new Date().toISOString().slice(0, 10);
const r2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);
const fmtEntier = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString('fr-FR') : '0');
const fmtEur = (n) => (Number.isFinite(Number(n)) ? `${Math.round(Number(n)).toLocaleString('fr-FR')} €` : '?');
const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const median = (a) => { const x = a.filter(Number.isFinite).sort((p, q) => p - q); if (!x.length) return null; const m = Math.floor(x.length / 2); return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };


const ROLES = {
  implantation: { nom: 'Specialiste implantation', criteres: ['surface utile', 'prix foncier reel DVF', 'contraintes parcellaires', 'enveloppe fonciere [H]'] },
  mna: { nom: 'Specialiste M&A / reprise de site', criteres: ['surface du site existant', 'prix de reprise DVF', 'contraintes parcellaires', 'enveloppe de reprise [H]'] },
  franchise: { nom: 'Specialiste franchise', criteres: ['zone de chalandise (population)', 'concurrence proche', 'surface du local', 'prix foncier DVF'] },
  prospection: { nom: 'Specialiste prospection', criteres: ['bassin d entreprises (population)', 'effectifs et etablissements', 'surface du local', 'prix foncier DVF'] },
  tournee: { nom: 'Specialiste tournee', criteres: ['densite de rendez-vous (population)', 'temps de trajet', 'surface du local', 'prix foncier DVF'] },
  rh: { nom: 'Specialiste RH', criteres: ['acces et transports', 'logement (population)', 'surface du local', 'prix foncier DVF'] },
  autre: { nom: 'Specialiste generaliste', criteres: ['surface utile', 'prix foncier reel DVF', 'contraintes parcellaires', 'enveloppe [H]'] },
};
export function detecterMetier(payload = {}) {
  const users = Array.isArray(payload.historique) ? payload.historique.filter((m) => m.role === 'user').map((m) => String(m.content || '')) : [];
  const classer = (brut) => {
    if (/m&a|m a\b|reprise|reprendre|acquisition|ceder|céder|rachat/.test(brut)) return 'mna';
    if (/franchise|chalandise|concurrent/.test(brut)) return 'franchise';
    if (/prospection|prospect|bassin d.entreprise|effectif/.test(brut)) return 'prospection';
    if (/tourn[eé]e|rendez-vous|rdv|temps de trajet/.test(brut)) return 'tournee';
    if (/\brh\b|recrutement|salari|logement|transport|acces/.test(brut)) return 'rh';
    if (/implanta|entrep[oô]t|terrain|parcelle|b[âa]tir|local/.test(brut)) return 'implantation';
    return 'autre';
  };
  const actuel = norm(`${payload.metier || ''} ${payload.role || ''} ${payload.question || ''} ${payload.relance || ''}`);
  let m = classer(actuel);
  if (m === 'autre') {
    // Le métier se déduit d'abord du message courant ; sinon des messages de la mission en cours seulement (2 derniers),
    // jamais des missions précédentes du fil.
    const q = norm(payload.question || '');
    const precedents = users.filter((u) => norm(u) !== q).slice(-2).join(' ');
    if (precedents.trim()) m = classer(norm(precedents));
  }
  if (m === 'autre' && payload.metier && ROLES[payload.metier]) return payload.metier;
  return actuel.trim() ? m : 'implantation';
}
function communeDepuisTexte(txt = '') {
  const m = String(txt).match(/(?:[àa]|sur|pour|de|vers|autour de)\s+([A-ZÀ-Ý][\p{L}'’\- ]{1,35})/u);
  if (!m) return null;
  const nom = m[1].split(/\s+(?:pour|avec|dans|en|afin|une|un|le|la|les)\b/i)[0].replace(/[.,;:]+$/, '').trim();
  return nom.length >= 2 ? nom : null;
}
async function resoudreCommune(payload = {}, net) {
  const dossier = payload.dossier || {};
  const rows = dossier.rows || dossier.resultats || dossier.candidats || [];
  const best = rows.find((r) => String(r.code || r.commune?.code || '') === String(dossier.bestCode || '')) || rows[0] || null;
  if (best) {
    const commune = best.commune || best;
    const code = String(commune.code || best.code || dossier.bestCode || dossier.code || '').trim();
    if (code) return { code, nom: commune.nom || best.nom || '', dept: String(commune.dept || best.dept || '').toUpperCase(), lat: Number(commune.centre?.lat ?? commune.lat ?? best.lat), lon: Number(commune.centre?.lon ?? commune.lon ?? best.lon), population: commune.population ?? best.pop ?? null };
  }
  if (payload.commune && typeof payload.commune === 'object' && payload.commune.code) return resoudreCommune({ dossier: { bestCode: payload.commune.code, rows: [payload.commune] } }, net);
  const codeDirect = String(payload.code || (typeof payload.commune === 'string' && /^\d[\dAB]{4}$/i.test(payload.commune) ? payload.commune : '') || dossier.bestCode || dossier.code || '').trim();
  let nom = typeof payload.commune === 'string' && !/^\d/.test(payload.commune) ? payload.commune : (payload.communeNom || payload.commune?.nom || dossier.nom || '');
  const historique = Array.isArray(payload.historique) ? payload.historique : [];
  const textes = [payload.relance, payload.question, ...historique.filter((m) => m.role === 'user').map((m) => m.content).reverse()].filter(Boolean);
  // Nom de commune : fourni explicitement, sinon extrait du message courant puis de l'historique (jamais une liste ecrite en dur).
  if (codeDirect) {
    const url = `https://geo.api.gouv.fr/communes/${encodeURIComponent(codeDirect)}?fields=code,nom,centre,codeDepartement,population&format=json`;
    const j = await (await net(url, 'geo.api — commune par code')).json();
    const lat = Number(j.centre?.coordinates?.[1]), lon = Number(j.centre?.coordinates?.[0]);
    return { code: String(j.code || codeDirect), nom: j.nom || '', dept: String(j.codeDepartement || '').toUpperCase(), lat, lon, population: j.population ?? null };
  }
  if (!nom) for (const t of textes) { const c = communeDepuisTexte(t); if (c) { nom = c; break; } }
  if (nom) {
    const url = `https://geo.api.gouv.fr/communes?nom=${encodeURIComponent(nom)}&fields=code,nom,centre,codeDepartement,population&format=json&limit=1`;
    const arr = await (await net(url, 'geo.api — commune par nom')).json();
    if (Array.isArray(arr) && arr[0]) {
      const j = arr[0]; const lat = Number(j.centre?.coordinates?.[1]), lon = Number(j.centre?.coordinates?.[0]);
      return { code: String(j.code), nom: j.nom || nom, dept: String(j.codeDepartement || '').toUpperCase(), lat, lon, population: j.population ?? null };
    }
  }
  if (Number.isFinite(Number(payload.lat)) && Number.isFinite(Number(payload.lon))) {
    const url = `https://geo.api.gouv.fr/communes?lat=${payload.lat}&lon=${payload.lon}&fields=code,nom,centre,codeDepartement,population&format=json`;
    const arr = await (await net(url, 'geo.api — commune par point')).json();
    if (Array.isArray(arr) && arr[0]) { const j = arr[0]; return { code: String(j.code), nom: j.nom || '', dept: String(j.codeDepartement || '').toUpperCase(), lat: Number(payload.lat), lon: Number(payload.lon), population: j.population ?? null }; }
  }
  return { code: '', nom: nom || '', dept: '', lat: null, lon: null, population: null };
}
function choisirSelonRole(chiffrages = [], metier = 'implantation') {
  if (metier === 'implantation' || !ROLES[metier]) return choisirParcelle(chiffrages);
  const eligibles = chiffrages.filter((c) => c.foncier?.reel != null && c.entre_enveloppe !== false);
  const score = (c) => (README_ZONE_BONUS[c.zone] || 0) + (Number(c.surface) || 0) / 1000;
  if (!eligibles.length) return [...chiffrages].filter((c) => c.foncier?.reel != null).sort((a, b) => (a.foncier.reel - b.foncier.reel) || String(a.parcelle).localeCompare(String(b.parcelle)))[0] || null;
  return [...eligibles].sort((a, b) => score(b) - score(a) || String(a.parcelle).localeCompare(String(b.parcelle)))[0] || null;
}
const README_ZONE_BONUS = { U: 100, AU: 50 };

export function mutationsDvf(rows = []) {
  const by = new Map();
  for (const r of rows) {
    const id = r.id_mutation || `${r.date_mutation}-${r.valeur_fonciere}`;
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(r);
  }
  const out = [];
  for (const [id, rs] of by) {
    const premier = rs[0];
    const valeur = Number(premier.valeur_fonciere);
    const surfTerrain = Math.max(0, ...rs.map((r) => Number(r.surface_terrain) || 0));
    const surfBati = Math.max(0, ...rs.map((r) => Number(r.surface_reelle_bati) || 0));
    const types = [...new Set(rs.map((r) => r.type_local).filter(Boolean))];
    const landOnly = surfBati === 0 && types.length === 0;
    out.push({
      id_mutation: id, date: premier.date_mutation || null, nature: premier.nature_mutation || null,
      valeur_fonciere: Number.isFinite(valeur) ? valeur : null,
      surface_terrain: surfTerrain || null, surface_bati: surfBati || null, types,
      prix_m2_terrain: Number.isFinite(valeur) && surfTerrain > 0 ? r2(valeur / surfTerrain) : null,
      terrain_seul: landOnly, latitude: premier.latitude != null ? Number(premier.latitude) : null,
      longitude: premier.longitude != null ? Number(premier.longitude) : null,
      adresse: [premier.adresse_numero, premier.adresse_nom_voie].filter(Boolean).join(' ') || null,
      source: 'DVF géolocalisées (DGFiP / data.gouv.fr)',
    });
  }
  return out.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

export function chiffrerParcelle(candidat, prixM2, { budgetFoncier = 21000, viabilisationM2 = 35, amenagementM2 = 10, tauxTfpbCumule = null, tauxTfpnbCumule = null, delaiAdsMois = 2 } = {}) {
  const surface = Number(candidat.contenance ?? candidat.surface) || 0;
  const prix = Number(prixM2);
  const foncier = Number.isFinite(prix) && surface ? r2(surface * prix) : null;
  const viabilisation = r2(surface * viabilisationM2);
  const amenagement = r2(surface * amenagementM2);
  const totalTravaux = r2((viabilisation || 0) + (amenagement || 0));
  const total = foncier != null ? r2(foncier + totalTravaux) : null;
  // Hypothèse explicite : base taxable = 0,5 % de la valeur foncière [H] (la valeur locative cadastrale réelle n'est pas publiée dans les sources lues).
  const baseHypothetique = foncier != null ? r2(foncier * 0.005) : null;
  const taux = Number(tauxTfpnbCumule ?? tauxTfpbCumule);
  const taxeAnnuelle = baseHypothetique != null && Number.isFinite(taux) ? r2(baseHypothetique * taux / 100) : null;
  return {
    parcelle: candidat.id, surface, zone: candidat.zone || candidat.zoneType || null,
    lat: Number.isFinite(Number(candidat.lat)) ? Number(candidat.lat) : null, lon: Number.isFinite(Number(candidat.lon)) ? Number(candidat.lon) : null,
    verdict: candidat.verdict || null, contraintes: candidat.contraintes || [], communeLat: null,
    prix_reference_m2: Number.isFinite(prix) ? r2(prix) : null,
    foncier: { reel: foncier, source: 'DVF comparable (prix réel des ventes)', date: aujourdhui() },
    viabilisation: { hypothese: viabilisation, taux_m2: viabilisationM2, marque: '[H]' },
    amenagement: { hypothese: amenagement, taux_m2: amenagementM2, marque: '[H]' },
    total_travaux_hypothetique: totalTravaux,
    total: { reel_plus_hypotheses: total, part_reelle: foncier, part_hypothese: totalTravaux },
    taxe_fonciere: { taux_cumule_pct: Number.isFinite(taux) ? taux : null, base_taxable_hypothese: baseHypothetique, base_marque: '[H]', montant_annuel_hypothese: taxeAnnuelle, source: 'Taxe foncière 2026 par commune (data.gouv.fr)' },
    delais: { instruction_ads_mois: delaiAdsMois, marque: '[H]', raison: 'aucune source communale de délai ADS publiée dans les sources lues' },
    enveloppe_fonciere_hypothese: budgetFoncier, marque_enveloppe: '[H]',
    entre_enveloppe: foncier != null ? foncier <= budgetFoncier : null,
  };
}
function aujourdhui() { return todayIso(); }

export function choisirParcelle(chiffrages = []) {
  const eligibles = chiffrages.filter((c) => c.foncier?.reel != null && c.entre_enveloppe !== false);
  if (eligibles.length) return [...eligibles].sort((a, b) => b.surface - a.surface || String(a.parcelle).localeCompare(String(b.parcelle)))[0];
  return [...chiffrages].filter((c) => c.foncier?.reel != null).sort((a, b) => (a.foncier.reel - b.foncier.reel) || String(a.parcelle).localeCompare(String(b.parcelle)))[0] || null;
}

async function chargerTaxe(code, net) {
  const ds = await (await net(`${DATA_GOUV}taxe-fonciere-2026-taux-votes-par-commune-2023-2026/`, 'data.gouv — taxe foncière')).json();
  const res = (ds.resources || []).find((r) => /csv/i.test(String(r.format || '')) && r.url);
  if (!res?.url) throw new Error('ressource CSV taxe foncière introuvable');
  const txt = await (await net(res.url, 'taxe foncière — CSV national')).text();
  const lignes = txt.split(/\r?\n/).filter(Boolean);
  const head = lignes[0].split(',').map((x) => x.replace(/^\uFEFF/, '').trim());
  const iCode = head.indexOf('code_insee');
  if (iCode < 0) throw new Error('colonne code_insee absente du CSV taxe foncière');
  const ligne = lignes.slice(1).map((l) => l.split(',')).find((cols) => String(cols[iCode] || '').trim() === String(code));
  if (!ligne) throw new Error(`commune ${code} absente du CSV taxe foncière`);
  const val = (nom) => { const i = head.indexOf(nom); const n = Number(ligne[i]); return i >= 0 && Number.isFinite(n) ? n : null; };
  return {
    commune: ligne[head.indexOf('commune')] || null,
    taux_tfpb_commune_2026_pct: val('taux_tfpb_commune_2026_pct'),
    taux_tfpb_cumule_2026_pct: val('taux_tfpb_commune_et_intercommunalite_2026_pct'),
    taux_tfpnb_cumule_2026_pct: val('taux_tfpnb_commune_et_intercommunalite_2026_pct'),
    source: 'Taxe foncière 2026 : taux votés par commune 2023-2026 (DGFiP / DGCL, data.gouv.fr)',
    url: res.url, date: '2026', millesime: '2026',
  };
}

async function chargerDvf(annees, code, net) {
  const ds = await (await net(`${DATA_GOUV}demandes-de-valeurs-foncieres-geolocalisees/`, 'data.gouv — DVF géolocalisées')).json();
  const resources = (ds.resources || []).filter((r) => r.id && /DVF\s+\d{4}/i.test(String(r.title || '')));
  const out = { source: 'DVF géolocalisées (DGFiP / data.gouv.fr, API tabulaire)', annees: [], mutations: [], comparaisons: [], tronque: false, date: todayIso(), notes: [] };
  for (const annee of annees) {
    const r = resources.find((x) => new RegExp(`DVF\\s+${annee}\\b`, 'i').test(String(x.title || '')));
    if (!r) { out.notes.push(`DVF ${annee} : ressource absente de la découverte`); continue; }
    const url = `${TABULAR}${r.id}/data/?page=1&page_size=100&code_commune__exact=${encodeURIComponent(code)}`;
    const j = await (await net(url, `DVF ${annee} — ventes commune ${code}`)).json();
    const rows = Array.isArray(j.data) ? j.data : [];
    if (rows.length >= 100) out.tronque = true;
    const muts = mutationsDvf(rows);
    out.annees.push({ annee, resourceTitle: r.title, resourceId: r.id, url, lignes: rows.length, mutations: muts.length });
    for (const m of muts) out.mutations.push({ ...m, annee });
    out.comparaisons.push(...muts.filter((m) => m.terrain_seul && m.prix_m2_terrain != null).map((m) => ({ ...m, annee })));
  }
  return out;
}

function carteDossier(state) {
  const cb = state?.constructibilite || null;
  const commune = cb?.commune || state?.dossier?.commune || { lat: state?.dossier?.lat ?? null, lon: state?.dossier?.lon ?? null };
  const decisionFinale = [...(state?.tours || [])].sort((a, b) => b.tour - a.tour).find((t) => t.decision?.parcelle)?.decision || null;
  const parcelleDecision = decisionFinale?.parcelle || null;
  const sourceParcelle = cb?.parcelles?.source || 'Cadastre Etalab / DGFiP — WFS cadastre (id, contenance, lat, lon)';
  const dateRef = cb?.date || state?.date || todayIso();
  const vus = new Set();
  const classement = [...(cb?.classement || []), ...(cb?.classementAvant || [])].filter((c) => {
    if (!c || !c.id || vus.has(c.id)) return false;
    vus.add(c.id); return Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lon));
  });
  const versPoint = (c) => ({
    id: c.id, lat: Number(c.lat), lon: Number(c.lon), surface: c.contenance ?? c.surface ?? null,
    zone: c.zone || c.zoneType || null, verdict: c.verdict?.statut || null, raison: c.verdict?.raison || null,
    role: c.id === parcelleDecision ? 'retenue' : 'ecartee', exclue: !!c.exclue,
    source: sourceParcelle, date: dateRef, valeur: `${fmtEntier(c.contenance ?? c.surface ?? 0)} m²${c.id === parcelleDecision ? ' — retenue' : ' — écartée'}`,
    contraintes: (c.contraintes || []).map((x) => ({ type: x.type, libelle: x.libelle || '', source: x.source || '', date: x.date || null, sourceUrl: x.url || null })),
  });
  // La parcelle retenue (issue du tour 2 ou du fait nouveau du tour 3) reste toujours posée, même hors du trio de tête.
  const parcelles = classement.slice(0, 12).map(versPoint);
  if (parcelleDecision && !parcelles.some((p) => p.id === parcelleDecision)) {
    const c = classement.find((x) => x.id === parcelleDecision);
    const tourChangement = [...(state?.tours || [])].reverse().find((t) => t.changement)?.changement || null;
    const lat = Number(c?.lat ?? tourChangement?.lat), lon = Number(c?.lon ?? tourChangement?.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) parcelles.unshift(versPoint({ ...(c || {}), id: parcelleDecision, lat, lon, surface: c?.contenance ?? c?.surface ?? decisionFinale?.surface ?? null }));
  }
  const contraintes = [];
  const ajouter = (c) => {
    if (!c || !Number.isFinite(Number(c.lat)) || !Number.isFinite(Number(c.lon))) return;
    const cle = `${c.type}:${c.libelle || ''}:${c.source || ''}:${c.code || ''}`;
    if (contraintes.some((x) => x.cle === cle)) return;
    contraintes.push({ cle, type: c.type || 'contrainte', libelle: c.libelle || c.type || 'contrainte', lat: Number(c.lat), lon: Number(c.lon), source: c.source || 'source non publiée', date: c.date || dateRef, sourceUrl: c.url || null, valeur: c.protection || (c.distanceM != null ? `${c.distanceM} m (rayon ${c.rayonM || 500} m)` : c.code || 'emprise publiée'), parcelles: c.parcelles || [] });
  };
  for (const c of cb?.contraintes || []) ajouter(c);
  for (const c of cb?.contraintesCommune || []) ajouter(c);
  if (cb?.zones?.publie && Number.isFinite(Number(commune.lat)) && Number.isFinite(Number(commune.lon))) {
    contraintes.push({ cle: 'zonage', type: 'zonage', libelle: `Zonage GPU — ${cb.zones.source || 'règlement publié'}`, lat: Number(commune.lat), lon: Number(commune.lon), source: cb.zones.source || 'API Carto GPU', date: cb.zones.date || dateRef, sourceUrl: cb.zones.url || null, valeur: `${cb.zones.zonesCount ?? '?'} zone(s), ${fmtEntier(cb.zones.parcellesAssignees || 0)} parcelle(s) rattachée(s)` });
  }
  const tourChangement = [...(state?.tours || [])].reverse().find((t) => t.changement)?.changement || null;
  let faitNouveau = null;
  if (tourChangement) {
    const dec = parcelles.find((p) => p.id === tourChangement.apres);
    const lat = Number(tourChangement.lat ?? dec?.lat), lon = Number(tourChangement.lon ?? dec?.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) faitNouveau = { type: tourChangement.type || 'dvf', libelle: `Fait nouveau : ${tourChangement.avant} → ${tourChangement.apres} — ${tourChangement.raison}`, lat, lon, source: tourChangement.source || 'DVF', date: tourChangement.date || dateRef, valeur: tourChangement.valeur || `${tourChangement.avant} → ${tourChangement.apres}`, avant: tourChangement.avant, apres: tourChangement.apres };
  }
  const tout = [...parcelles, ...contraintes, ...(faitNouveau ? [faitNouveau] : [])];
  if (!tout.length) return null;
  const lats = tout.map((x) => x.lat), lons = tout.map((x) => x.lon);
  return {
    label: `Dossier ${state?.metier || 'investissement'} — ${state?.nom || commune.nom || state?.code || ''}`,
    source: `${sourceParcelle}, packs contraintes départementaux, DVF data.gouv.fr — date ${dateRef}`,
    centre: { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lon: (Math.min(...lons) + Math.max(...lons)) / 2 },
    bbox: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
    parcelleRetenue: parcelleDecision,
    parcelles, contraintes, faitNouveau,
    date: dateRef,
  };
}

const DIM_COUVERTE = ['commune', 'zonage', 'ppr', 'parcellaire', 'verdicts', 'monuments', 'sites'];
const LABEL_COUVERTE = { commune: 'commune', zonage: 'zonage', ppr: 'PPR', parcellaire: 'parcellaire', verdicts: 'verdicts', monuments: 'monuments', sites: 'sites' };
async function chargerCouverture(env, requestUrl) {
  if (!env?.ASSETS?.fetch) return null;
  try {
    const base = requestUrl || 'https://local/';
    const res = await env.ASSETS.fetch(new Request(new URL('/atlas/referentiels/couverture.json', base), { method: 'GET' }));
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}
export function couverturePour(couverture, code, dept) {
  if (!couverture?.dimensions) return { ligne: null, dimensions: null };
  const d = String(dept || '').toUpperCase();
  const c = String(code || '');
  const tokens = [];
  const details = [];
  const dims = {};
  for (const key of DIM_COUVERTE) {
    const dim = couverture.dimensions[key];
    if (!dim) { dims[key] = { couvert: null }; continue; }
    const gap = (dim.nonCouverts || []).find((x) => String(x.territoire) === d && (!x.code || String(x.code) === c));
    const label = LABEL_COUVERTE[key] || key;
    if (gap) {
      tokens.push(`${label} ✗`);
      dims[key] = { couvert: false, statut: gap.statut, urlTestee: gap.urlTestee || null, codeHttp: gap.codeHttp ?? null, reponseServeur: gap.reponseServeur || null, raison: gap.raison || null, date: gap.date || couverture.date };
      details.push(`${label} : ${gap.statut} — ${gap.raison} (${gap.date || couverture.date})`);
    } else {
      tokens.push(`${label} ✓`);
      dims[key] = { couvert: true };
    }
  }
  const metro = !/^\d{3}$/.test(d);
  const ligne = `Couverture ${couverture.date}${metro ? ' (métropole)' : ` — territoire ${d}`} : ${tokens.join(' · ')}${details.length ? ` — ${details.join(' ; ')}` : ' — aucune unité manquante'}`;
  return { ligne, dimensions: dims, date: couverture.date, source: '/atlas/referentiels/couverture.json' };
}

function texteInvestissement(state) {
  const L = [`## Décision d’investissement — ${state.nom || state.commune?.nom || state.code} (${state.code})`];
  if (state.couverture?.ligne) L.push(`- **État de couverture** : ${state.couverture.ligne}.`);
  L.push(`- Métier : **${state.metier || 'implantation'}** — rôle : ${state.role || 'spécialiste'} ; critères : ${(state.criteres || []).join(', ')}.`);
  L.push(`- Tours enregistrés : ${state.tours.length}/3 ; dossier mémoire : ${state.cache || 'non'} ; date : ${state.date}.`);
  const dernierTour = state.tours[state.tours.length - 1];
  if (dernierTour?.changement) L.push(`### Ce qui a changé depuis le tour précédent`, `- **${dernierTour.changement.avant} → ${dernierTour.changement.apres}** — ${dernierTour.changement.raison} — source ${dernierTour.changement.source || 'DVF'} — date ${dernierTour.changement.date || state.date}.`);
  for (const t of state.tours) {
    L.push(`### Tour ${t.tour} — ${t.titre}`);
    for (const x of t.faits || []) L.push(`- ${x}`);
    if (t.decision) L.push(`- Décision : **${t.decision.parcelle || 'aucune'}**${t.decision.surface ? ` (${t.decision.surface} m²)` : ''} — ${t.decision.motif || ''}`);
    if (t.changement) L.push(`- Changement : ${t.changement.avant} → ${t.changement.apres} — ${t.changement.raison}`);
    for (const b of t.blocages || []) L.push(`- Blocage daté : ${b.source || 'source'} — ${b.raison} (${b.date || state.date})`);
  }
  if (state.faitsReels?.length) { L.push('### Faits réels (source, date, URL)'); for (const f of state.faitsReels.slice(-12)) L.push(`- [R] ${f.libelle} — source : ${f.source} — date : ${f.date || '?'}${f.url ? ` — ${f.url}` : ''}`); }
  if (state.hypotheses?.length) { L.push('### Hypothèses [H]'); for (const h of state.hypotheses) L.push(`- ${h.marque || '[H]'} ${h.code ? `${h.code} ` : ''}${h.texte}`); }
  return L.join('\n');
}

export async function repondreInvestissement(payload = {}, options = {}) {
  const { env } = options;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const base = options.requestUrl || 'https://atlas.internal/';
  const fetchImpl = options.fetchImpl || ((...a) => fetch(...a));
  const LIMIT = Math.max(1, Math.min(10, Number(options.maxNet) || 10));
  let used = 0; const journal = [];
  const net = async (url, libelle) => {
    if (used >= LIMIT) { const e = new Error('budget de sous-requêtes atteint'); e.code = 'BUDGET'; journal.push({ libelle, url, ok: false, raison: 'budget atteint' }); throw e; }
    used += 1;
    try {
      const res = await fetchImpl(url, { headers: { Accept: 'application/json, text/csv, */*', 'User-Agent': 'ATLAS/1.0 (investissement)' }, signal: AbortSignal.timeout(45000), redirect: 'follow' });
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      journal.push({ libelle, url, ok: true });
      return res;
    } catch (e) { journal.push({ libelle, url, ok: false, raison: String(e.message || e) }); throw e; }
  };
  const dossier = payload.dossier || {};
  const today = todayIso();
  const metier = detecterMetier(payload);
  const role = ROLES[metier] || ROLES.autre;
  let resolved = null;
  try { resolved = await resoudreCommune(payload, net); } catch (e) { journal.push({ libelle: 'résolution commune', ok: false, raison: String(e.message || e) }); }
  const code = String(resolved?.code || '').trim();
  const nom = resolved?.nom || '';
  const dept = String(resolved?.dept || '').toUpperCase();
  if (!code) return { ok: false, besoinPrecision: 'commune', questionAmbigue: 'Dans quelle commune, quelle adresse ou quel point se situe la mission ?', texte: '## Dossier d’investissement — une précision\nDans quelle commune, quelle adresse ou quel point se situe la mission ? Aucun chiffre inventé avant cette réponse.', tours: [], sousRequetes: used, comptes: { plafond: LIMIT, utilises: used, journal }, date: today };
  if (metier === 'autre' && !payload.metier) return { ok: false, besoinPrecision: 'metier', questionAmbigue: 'Quel métier préparez-vous (implantation, reprise/M&A, franchise, prospection, tournée, RH) ?', texte: '## Dossier d’investissement — une précision\nQuel métier préparez-vous (implantation, reprise/M&A, franchise, prospection, tournée, RH) ? Un seul métier suffit pour lancer le dossier.', tours: [], sousRequetes: used, comptes: { plafond: LIMIT, utilises: used, journal }, date: today };
  const dossierResolu = payload.dossier?.rows?.length ? payload.dossier : { bestCode: code, rows: [{ code, nom, dept, centre: { lat: resolved.lat, lon: resolved.lon }, population: resolved.population }] };
  const cacheKey = `atlas-investissement/dossier/${code}${metier === 'implantation' ? '' : `-${metier}`}.json`;
  if (payload.effacerCache && env?.AI_SESSIONS?.delete) {
    for (const k of [cacheKey]) { try { await env.AI_SESSIONS.delete(k); } catch (e) { journal.push({ libelle: 'effacement cache', ok: false, raison: String(e.message || e) }); } }
    try { const inv = await effacerCacheConstructibilite(env, code); journal.push({ libelle: 'invalidation cache constructibilité', ok: true, effacees: inv.effacees }); } catch (e) { journal.push({ libelle: 'invalidation cache constructibilité', ok: false, raison: String(e.message || e) }); }
  }
  let state = null; let cache = 'absent';
  if (env?.AI_SESSIONS && typeof env.AI_SESSIONS.get === 'function') {
    try { const obj = await env.AI_SESSIONS.get(cacheKey); if (obj) { const parsed = JSON.parse(await obj.text()); if (parsed?.code === code) { state = parsed; cache = 'R2 (lecture)'; } } } catch (e) { journal.push({ libelle: 'cache R2', ok: false, raison: String(e.message || e) }); }
  }
  if (!state) state = { code, nom, dept, date: today, metier, role: role.nom, criteres: role.criteres, relances: [], tours: [], dossier: dossierResolu, constructibilite: null, faitsReels: [], hypotheses: [] };
  if (!state.metier) { state.metier = metier; state.role = role.nom; state.criteres = role.criteres; }
  const tour = Math.max(1, Math.min(3, Number(payload.tour) || (state.tours.length + 1)));
  if (payload.relance) state.relances.push({ tour, texte: String(payload.relance).slice(0, 400) });
  const histUser = Array.isArray(payload.historique) ? payload.historique.filter((m) => m.role === 'user').map((m) => m.content || '').join(' ') : '';
  const budgetTxt = `${payload.question || ''} ${payload.relance || ''} ${histUser}`.match(/budget[^0-9]{0,20}(\d[\d\s.]{2,})/i);
  const budgetFoncier = Number(payload.budgetFoncier) || (budgetTxt ? Number(budgetTxt[1].replace(/[\s.]/g, '')) : 0) || 21000;
  const blocages = [];
  try {
    if (tour === 1) {
      let cb = payload.constructibilite || state.constructibilite;
      if (!cb) {
        cb = await repondreConstructibilite({ ...payload, dossier: dossierResolu }, { env, fetchImpl, requestUrl: options.requestUrl, maxNet: 10, onEvent: onProgress, autoriserDirect: options.autoriserDirect });
      }
      state.constructibilite = cb;
      const best = cb.classement?.[0] || cb.classementAvant?.find((c) => !c.exclue) || null;
      const t = {
        tour: 1, titre: 'Recherche de terrain et verdict de contraintes', date: today,
        faits: [
          `${cb.parcelles?.total ?? '?'} parcelle(s), seuil ${cb.seuil ?? '?'} m² ; zonage ${cb.zones?.publie ? 'publié' : 'non publié'} ; PPR ${cb.ppr?.lu ? `lu (${cb.ppr.features} emprise(s))` : 'non lu'} ; sites ${cb.sourcesContraintes?.some((s) => /Sites/i.test(s.nom)) ? 'publiés' : 'non publiés'} ; monuments ${cb.sourcesContraintes?.some((s) => /Mérimée/i.test(s.nom)) ? 'publiés' : 'non publiés'}`,
          ...(cb.classementAvant || []).slice(0, 3).map((c) => `${c.id} : ${c.contenance} m² — ${c.verdict?.libelle || 'contraintes non publiées'}${c.exclue ? ` (${c.contraintes?.[0]?.type || 'contrainte'})` : ''}`),
          cb.changement ? `La meilleure parcelle ${cb.changement.avant.id} est exclue : ${cb.changement.raison}` : 'Aucune exclusion de la meilleure parcelle.',
        ],
        decision: best ? { parcelle: best.id, surface: best.contenance, verdict: best.verdict?.statut || null, motif: 'meilleure parcelle éligible au seuil après contraintes' } : null,
        blocages: (cb.blocages || []).map((b) => ({ source: b.source, raison: b.raison, date: b.date || today })),
      };
      state.tours = state.tours.filter((x) => x.tour !== 1); state.tours.push(t); state.tours.sort((a, b) => a.tour - b.tour);
    } else if (tour === 2) {
      const cb = state.constructibilite || (await repondreConstructibilite({ ...payload, dossier: dossierResolu }, { env, fetchImpl, requestUrl: options.requestUrl, maxNet: 10, onEvent: onProgress, autoriserDirect: options.autoriserDirect }));
      state.constructibilite = cb;
      const annees2 = payload.anneesTour2 || [2023, 2024];
      const dvf = await chargerDvf(annees2, code, net);
      const comps = dvf.comparaisons || [];
      const prix = median(comps.map((c) => c.prix_m2_terrain));
      let taxe = null;
      try { taxe = await chargerTaxe(code, net); } catch (e) { blocages.push({ source: 'taxe foncière', raison: String(e.message || e).slice(0, 160), date: today }); }
      const candidats = (cb.classement || []).filter((c) => c.verdict?.statut !== 'bloquee');
      const chiffrages = candidats.map((c) => chiffrerParcelle(c, prix, { budgetFoncier, tauxTfpbCumule: taxe?.taux_tfpb_cumule_2026_pct ?? null, tauxTfpnbCumule: taxe?.taux_tfpnb_cumule_2026_pct ?? null }));
      const choix = choisirSelonRole(chiffrages, metier);
      const t = {
        tour: 2, titre: 'Chiffrage réel et hypothèses explicites', date: today,
        faits: [
          `DVF ${annees2.join('/')} : ${comps.length} vente(s) de terrain comparable(s) ; prix médian ${prix != null ? `${r2(prix)} €/m²` : 'non calculable'} ; ${dvf.tronque ? 'lecture tronquée à 100 lignes (blocage daté)' : 'lecture complète des pages lues'}`,
          ...comps.slice(0, 4).map((c) => `${c.date} : ${fmtEur(c.valeur_fonciere)} pour ${c.surface_terrain} m² = ${c.prix_m2_terrain} €/m² (${c.id_mutation}, ${c.source})`),
          taxe ? `Taxe foncière 2026 : TFPB cumulée ${taxe.taux_tfpb_cumule_2026_pct ?? '?'} % ; TFPNB cumulée ${taxe.taux_tfpnb_cumule_2026_pct ?? '?'} % — source ${taxe.source}` : 'Taxe foncière non lue (voir blocage daté).',
          'Hypothèses explicites [H] : viabilisation 35 €/m², aménagement 10 €/m², instruction ADS 2 mois, base taxable = 0,5 % de la valeur foncière, enveloppe foncière 21 000 €.',
          ...chiffrages.slice(0, 4).map((c) => `${c.parcelle} : ${c.surface} m², foncier ${fmtEur(c.foncier?.reel)} (réel), travaux ${fmtEur(c.total_travaux_hypothetique)} [H], total ${fmtEur(c.total?.reel_plus_hypotheses)}, taxe annuelle ${fmtEur(c.taxe_fonciere?.montant_annuel_hypothese)} [H]`),
        ],
        chiffrages,
        dvf: { ...dvf, comparaisons: comps.slice(0, 12) },
        taxe,
        role: role.nom, criteres: role.criteres,
        faitsReels: [
          ...comps.slice(0, 6).map((c) => ({ type: 'dvf', libelle: `Vente terrain ${c.date} — ${fmtEur(c.valeur_fonciere)} / ${c.surface_terrain} m² = ${c.prix_m2_terrain} €/m²`, source: c.source, date: c.date, url: 'https://www.data.gouv.fr/api/1/datasets/demandes-de-valeurs-foncieres-geolocalisees/', id: c.id_mutation })),
          ...(taxe ? [{ type: 'taxe_fonciere', libelle: `Taxe foncière 2026 : TFPB cumulée ${taxe.taux_tfpb_cumule_2026_pct ?? '?'} % ; TFPNB cumulée ${taxe.taux_tfpnb_cumule_2026_pct ?? '?'} %`, source: taxe.source, date: taxe.date, url: taxe.url }] : []),
          ...(choix ? [{ type: 'prix_reference', libelle: `Prix médian terrain comparable : ${prix != null ? `${r2(prix)} €/m²` : 'non calculable'}`, source: 'DVF géolocalisées (DGFiP / data.gouv.fr)', date: comps[0]?.date || today, url: 'https://www.data.gouv.fr/api/1/datasets/demandes-de-valeurs-foncieres-geolocalisees/' }] : []),
        ],
        hypotheses: [
          { code: 'H1', texte: 'viabilisation 35 €/m²', marque: '[H]' },
          { code: 'H2', texte: 'aménagement 10 €/m²', marque: '[H]' },
          { code: 'H3', texte: 'instruction ADS 2 mois (aucune source communale publiée)', marque: '[H]' },
          { code: 'H4', texte: 'base taxable = 0,5 % de la valeur foncière', marque: '[H]' },
          { code: 'H5', texte: `enveloppe foncière ${fmtEur(budgetFoncier)}`, marque: '[H]' },
        ],
        decision: choix ? { parcelle: choix.parcelle, surface: choix.surface, motif: `${role.nom} : ${role.criteres.join(', ')} — choix dans l’enveloppe foncière [H] de ${fmtEur(budgetFoncier)} ; foncier réel ${fmtEur(choix.foncier?.reel)}` } : null,
        blocages,
      };
      state.tours = state.tours.filter((x) => x.tour !== 2); state.tours.push(t); state.tours.sort((a, b) => a.tour - b.tour);
      state.taxe = taxe; state.prixReference = prix;
    } else {
      const cb = state.constructibilite || (await repondreConstructibilite({ ...payload, dossier: dossierResolu }, { env, fetchImpl, requestUrl: options.requestUrl, maxNet: 10, onEvent: onProgress, autoriserDirect: options.autoriserDirect }));
      state.constructibilite = cb;
      const annee3 = payload.anneeTour3 || 2025;
      const dvf3 = await chargerDvf([annee3], code, net);
      const comps3 = dvf3.comparaisons || [];
      const newSale = [...comps3].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null;
      // Un fait nouveau n'est valide que s'il porte une date, un prix au m² et une surface publiés : jamais de prix 0 par défaut.
      const newSaleValide = !!(newSale && newSale.date && Number(newSale.prix_m2_terrain) > 0 && Number(newSale.surface_terrain) > 0);
      const prix = newSaleValide ? Number(newSale.prix_m2_terrain) : (state.prixReference ?? null);
      const taxe = state.taxe || null;
      const candidats = (cb.classement || []).filter((c) => c.verdict?.statut !== 'bloquee');
      const chiffrages = candidats.map((c) => chiffrerParcelle(c, prix, { budgetFoncier, tauxTfpbCumule: taxe?.taux_tfpb_cumule_2026_pct ?? null, tauxTfpnbCumule: taxe?.taux_tfpnb_cumule_2026_pct ?? null }));
      const choix = choisirSelonRole(chiffrages, metier);
      const avant = state.tours.find((x) => x.tour === 2)?.decision?.parcelle || null;
      const changement = newSaleValide && choix && avant && choix.parcelle !== avant ? {
        avant, apres: choix.parcelle,
        raison: `fait nouveau : vente DVF ${newSale.date} (${newSale.id_mutation || 'sans identifiant'}) à ${r2(newSale.prix_m2_terrain)} €/m² sur ${newSale.surface_terrain} m², source ${newSale.source || 'DVF'} ; le foncier de ${choix.parcelle} devient ${fmtEur(choix.foncier?.reel)} et tient dans l’enveloppe [H] de ${fmtEur(budgetFoncier)}`,
        source: newSale.source || 'DVF géolocalisées', date: newSale.date,
        lat: Number.isFinite(Number(choix.lat)) ? Number(choix.lat) : null, lon: Number.isFinite(Number(choix.lon)) ? Number(choix.lon) : null,
        valeur: `${r2(newSale.prix_m2_terrain)} €/m² sur ${newSale.surface_terrain} m² (${newSale.id_mutation || 'sans identifiant'})`,
        type: 'dvf',
      } : null;
      const t = {
        tour: 3, titre: 'Fait nouveau et bascule de la décision', date: today,
        faits: [
          newSaleValide ? `Nouvelle vente DVF ${newSale.date} : ${fmtEur(newSale.valeur_fonciere)} pour ${newSale.surface_terrain} m² = ${r2(newSale.prix_m2_terrain)} €/m² (${newSale.id_mutation || 'sans identifiant'})` : `Aucune nouvelle vente DVF ${annee3} publiable (date, prix/m² et surface requis) : décision inchangée, prix de référence conservé (${prix != null ? `${r2(prix)} €/m²` : 'non calculable'}).`,
          `Prix de référence mis à jour : ${prix != null ? `${r2(prix)} €/m²` : 'non calculable'} (${annee3}).`,
          ...chiffrages.slice(0, 4).map((c) => `${c.parcelle} : ${c.surface} m², foncier ${fmtEur(c.foncier?.reel)}, total ${fmtEur(c.total?.reel_plus_hypotheses)}, dans l’enveloppe : ${c.entre_enveloppe ? 'oui' : 'non'}`),
        ],
        chiffrages,
        dvf: { ...dvf3, comparaisons: comps3.slice(0, 12) },
        taxe,
        role: role.nom, criteres: role.criteres,
        faitsReels: [
          ...(newSale ? [{ type: 'dvf_nouveau', libelle: `Nouvelle vente DVF ${newSale.date} — ${fmtEur(newSale.valeur_fonciere)} / ${newSale.surface_terrain} m² = ${newSale.prix_m2_terrain} €/m²`, source: newSale.source, date: newSale.date, url: 'https://www.data.gouv.fr/api/1/datasets/demandes-de-valeurs-foncieres-geolocalisees/', id: newSale.id_mutation }] : []),
          ...(state.taxe ? [{ type: 'taxe_fonciere', libelle: `Taxe foncière 2026 : TFPNB cumulée ${state.taxe.taux_tfpnb_cumule_2026_pct ?? '?'} %`, source: state.taxe.source, date: state.taxe.date, url: state.taxe.url }] : []),
        ],
        hypotheses: [
          { code: 'H1', texte: 'viabilisation 35 €/m²', marque: '[H]' },
          { code: 'H2', texte: 'aménagement 10 €/m²', marque: '[H]' },
          { code: 'H3', texte: 'instruction ADS 2 mois (aucune source communale publiée)', marque: '[H]' },
          { code: 'H4', texte: 'base taxable = 0,5 % de la valeur foncière', marque: '[H]' },
          { code: 'H5', texte: `enveloppe foncière ${fmtEur(budgetFoncier)}`, marque: '[H]' },
        ],
        decision: choix ? { parcelle: choix.parcelle, surface: choix.surface, motif: `${role.nom} : ${role.criteres.join(', ')} — décision après le fait nouveau dans l’enveloppe [H] de ${fmtEur(budgetFoncier)} ; foncier réel ${fmtEur(choix.foncier?.reel)}` } : null,
        changement,
        blocages: [...blocages, ...(dvf3.tronque ? [{ source: 'DVF', raison: 'lecture tronquée à 100 lignes', date: today }] : [])],
      };
      state.tours = state.tours.filter((x) => x.tour !== 3); state.tours.push(t); state.tours.sort((a, b) => a.tour - b.tour);
    }
    const dernier = state.tours[state.tours.length - 1];
    const ajouterUniques = (cle, arr) => { for (const x of arr || []) { const k = `${x.type || x.code}:${x.libelle || x.texte}`; if (!state[cle].some((y) => `${y.type || y.code}:${y.libelle || y.texte}` === k)) state[cle].push(x); } };
    if (dernier) { ajouterUniques('faitsReels', dernier.faitsReels || (state.tours[1]?.faitsReels || [])); ajouterUniques('hypotheses', dernier.hypotheses || (state.tours[1]?.hypotheses || [])); }
    state.cache = cache === 'absent' ? 'écrit' : cache;
    if (env?.AI_SESSIONS && typeof env.AI_SESSIONS.put === 'function') {
      try { await env.AI_SESSIONS.put(cacheKey, JSON.stringify(state), { httpMetadata: { contentType: 'application/json' } }); }
      catch (e) { state.cache = 'R2 (écriture refusée)'; journal.push({ libelle: 'cache R2 écriture', ok: false, raison: String(e.message || e) }); }
    }
    const couv = couverturePour(await chargerCouverture(env, options.requestUrl), code, dept);
    state.couverture = couv;
    return { ok: true, ...state, tour, carte: carteDossier(state), texte: texteInvestissement(state), couverture: couv, sousRequetes: used, comptes: { plafond: LIMIT, utilises: used, journal }, date: today };
  } catch (e) {
    return { ok: false, ...state, tour, texte: `## Décision d’investissement — tour ${tour} indisponible\n${String(e.message || e).slice(0, 200)} : aucun chiffre inventé.`, blocages: [...blocages, { source: 'investissement', raison: String(e.message || e).slice(0, 180), date: today }], sousRequetes: used, comptes: { plafond: LIMIT, utilises: used, journal }, date: today };
  }
}
