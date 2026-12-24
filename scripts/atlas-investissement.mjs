// Étape 80 — décision d'investissement sur trois tours : terrain, chiffrage réel, fait nouveau.
// Les sources sont découvertes via data.gouv.fr (DVF géolocalisées, taxe foncière) et les
// hypothèses sont explicitement marquées [H]. Le dossier est conservé dans R2 (AI_SESSIONS).
import { repondreConstructibilite } from './atlas-constructibilite.mjs';

const DATA_GOUV = 'https://www.data.gouv.fr/api/1/datasets/';
const TABULAR = 'https://tabular-api.data.gouv.fr/api/resources/';
const todayIso = () => new Date().toISOString().slice(0, 10);
const r2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);
const fmtEur = (n) => (Number.isFinite(Number(n)) ? `${Math.round(Number(n)).toLocaleString('fr-FR')} €` : '?');
const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const median = (a) => { const x = a.filter(Number.isFinite).sort((p, q) => p - q); if (!x.length) return null; const m = Math.floor(x.length / 2); return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };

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

function texteInvestissement(state) {
  const L = [`## Décision d’investissement — ${state.commune?.nom || state.code} (${state.code})`];
  L.push(`- Tours enregistrés : ${state.tours.length}/3 ; dossier mémoire : ${state.cache || 'non'} ; date : ${state.date}.`);
  for (const t of state.tours) {
    L.push(`### Tour ${t.tour} — ${t.titre}`);
    for (const x of t.faits || []) L.push(`- ${x}`);
    if (t.decision) L.push(`- Décision : **${t.decision.parcelle || 'aucune'}**${t.decision.surface ? ` (${t.decision.surface} m²)` : ''} — ${t.decision.motif || ''}`);
    if (t.changement) L.push(`- Changement : ${t.changement.avant} → ${t.changement.apres} — ${t.changement.raison}`);
    for (const b of t.blocages || []) L.push(`- Blocage daté : ${b.source || 'source'} — ${b.raison} (${b.date || state.date})`);
  }
  return L.join('\n');
}

export async function repondreInvestissement(payload = {}, options = {}) {
  const { env } = options;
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
  const rows = dossier.rows || dossier.resultats || dossier.candidats || [];
  const best = rows.find((r) => String(r.code || r.commune?.code || '') === String(dossier.bestCode || '')) || rows[0] || {};
  const commune = best.commune || best || {};
  const code = String(commune.code || best.code || dossier.bestCode || dossier.code || dossier.commune?.code || '').trim();
  const nom = commune.nom || best.nom || dossier.commune?.nom || dossier.nom || '';
  const dept = String(commune.dept || best.dept || dossier.dept || (code ? (code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2)) : '')).toUpperCase();
  const today = todayIso();
  if (!code) return { ok: false, texte: '## Décision d’investissement — commune absente\nAucun code commune : aucun chiffre inventé.', tours: [], sousRequetes: used, comptes: { plafond: LIMIT, utilises: used, journal }, date: today };
  const cacheKey = `atlas-investissement/dossier/${code}.json`;
  let state = null; let cache = 'absent';
  if (env?.AI_SESSIONS && typeof env.AI_SESSIONS.get === 'function') {
    try { const obj = await env.AI_SESSIONS.get(cacheKey); if (obj) { const parsed = JSON.parse(await obj.text()); if (parsed?.code === code) { state = parsed; cache = 'R2 (lecture)'; } } } catch (e) { journal.push({ libelle: 'cache R2', ok: false, raison: String(e.message || e) }); }
  }
  if (!state) state = { code, nom, dept, date: today, tours: [], dossier, constructibilite: null };
  const tour = Math.max(1, Math.min(3, Number(payload.tour) || (state.tours.length + 1)));
  const budgetFoncier = Number(payload.budgetFoncier) || 21000;
  const blocages = [];
  try {
    if (tour === 1) {
      let cb = payload.constructibilite || state.constructibilite;
      if (!cb) {
        cb = await repondreConstructibilite({ ...payload, dossier }, { env, fetchImpl, requestUrl: options.requestUrl, maxNet: 10 });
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
      const cb = state.constructibilite || (await repondreConstructibilite({ ...payload, dossier }, { env, fetchImpl, requestUrl: options.requestUrl, maxNet: 10 }));
      state.constructibilite = cb;
      const annees2 = payload.anneesTour2 || [2023, 2024];
      const dvf = await chargerDvf(annees2, code, net);
      const comps = dvf.comparaisons || [];
      const prix = median(comps.map((c) => c.prix_m2_terrain));
      let taxe = null;
      try { taxe = await chargerTaxe(code, net); } catch (e) { blocages.push({ source: 'taxe foncière', raison: String(e.message || e).slice(0, 160), date: today }); }
      const candidats = (cb.classement || []).filter((c) => c.verdict?.statut !== 'bloquee');
      const chiffrages = candidats.map((c) => chiffrerParcelle(c, prix, { budgetFoncier, tauxTfpbCumule: taxe?.taux_tfpb_cumule_2026_pct ?? null, tauxTfpnbCumule: taxe?.taux_tfpnb_cumule_2026_pct ?? null }));
      const choix = choisirParcelle(chiffrages);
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
        decision: choix ? { parcelle: choix.parcelle, surface: choix.surface, motif: `meilleure surface éligible dans l’enveloppe foncière [H] de ${fmtEur(budgetFoncier)} ; foncier réel ${fmtEur(choix.foncier?.reel)}` } : null,
        blocages,
      };
      state.tours = state.tours.filter((x) => x.tour !== 2); state.tours.push(t); state.tours.sort((a, b) => a.tour - b.tour);
      state.taxe = taxe;
    } else {
      const cb = state.constructibilite || (await repondreConstructibilite({ ...payload, dossier }, { env, fetchImpl, requestUrl: options.requestUrl, maxNet: 10 }));
      state.constructibilite = cb;
      const annee3 = payload.anneeTour3 || 2025;
      const dvf3 = await chargerDvf([annee3], code, net);
      const comps3 = dvf3.comparaisons || [];
      const newSale = [...comps3].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null;
      const prix = newSale?.prix_m2_terrain ?? null;
      const taxe = state.taxe || null;
      const candidats = (cb.classement || []).filter((c) => c.verdict?.statut !== 'bloquee');
      const chiffrages = candidats.map((c) => chiffrerParcelle(c, prix, { budgetFoncier, tauxTfpbCumule: taxe?.taux_tfpb_cumule_2026_pct ?? null, tauxTfpnbCumule: taxe?.taux_tfpnb_cumule_2026_pct ?? null }));
      const choix = choisirParcelle(chiffrages);
      const avant = state.tours.find((x) => x.tour === 2)?.decision?.parcelle || null;
      const changement = choix && avant && choix.parcelle !== avant ? {
        avant, apres: choix.parcelle,
        raison: `fait nouveau : vente DVF ${newSale?.date || '?'} (${newSale?.id_mutation || '?'}) à ${newSale?.prix_m2_terrain ?? '?'} €/m² sur ${newSale?.surface_terrain ?? '?'} m², source ${newSale?.source || 'DVF'} ; le foncier de ${choix.parcelle} devient ${fmtEur(choix.foncier?.reel)} et tient dans l’enveloppe [H] de ${fmtEur(budgetFoncier)}`,
        source: newSale?.source || 'DVF géolocalisées', date: newSale?.date || today,
      } : null;
      const t = {
        tour: 3, titre: 'Fait nouveau et bascule de la décision', date: today,
        faits: [
          newSale ? `Nouvelle vente DVF ${newSale.date} : ${fmtEur(newSale.valeur_fonciere)} pour ${newSale.surface_terrain} m² = ${newSale.prix_m2_terrain} €/m² (${newSale.id_mutation})` : 'Aucune vente de terrain comparable dans la nouvelle année lue.',
          `Prix de référence mis à jour : ${prix != null ? `${r2(prix)} €/m²` : 'non calculable'} (${annee3}).`,
          ...chiffrages.slice(0, 4).map((c) => `${c.parcelle} : ${c.surface} m², foncier ${fmtEur(c.foncier?.reel)}, total ${fmtEur(c.total?.reel_plus_hypotheses)}, dans l’enveloppe : ${c.entre_enveloppe ? 'oui' : 'non'}`),
        ],
        chiffrages,
        dvf: { ...dvf3, comparaisons: comps3.slice(0, 12) },
        taxe,
        decision: choix ? { parcelle: choix.parcelle, surface: choix.surface, motif: `meilleure surface éligible dans l’enveloppe foncière [H] de ${fmtEur(budgetFoncier)} après le fait nouveau ; foncier réel ${fmtEur(choix.foncier?.reel)}` } : null,
        changement,
        blocages: [...blocages, ...(dvf3.tronque ? [{ source: 'DVF', raison: 'lecture tronquée à 100 lignes', date: today }] : [])],
      };
      state.tours = state.tours.filter((x) => x.tour !== 3); state.tours.push(t); state.tours.sort((a, b) => a.tour - b.tour);
    }
    state.cache = cache === 'absent' ? 'écrit' : cache;
    if (env?.AI_SESSIONS && typeof env.AI_SESSIONS.put === 'function') {
      try { await env.AI_SESSIONS.put(cacheKey, JSON.stringify(state), { httpMetadata: { contentType: 'application/json' } }); }
      catch (e) { state.cache = 'R2 (écriture refusée)'; journal.push({ libelle: 'cache R2 écriture', ok: false, raison: String(e.message || e) }); }
    }
    return { ok: true, ...state, tour, texte: texteInvestissement(state), sousRequetes: used, comptes: { plafond: LIMIT, utilises: used, journal }, date: today };
  } catch (e) {
    return { ok: false, ...state, tour, texte: `## Décision d’investissement — tour ${tour} indisponible\n${String(e.message || e).slice(0, 200)} : aucun chiffre inventé.`, blocages: [...blocages, { source: 'investissement', raison: String(e.message || e).slice(0, 180), date: today }], sousRequetes: used, comptes: { plafond: LIMIT, utilises: used, journal }, date: today };
  }
}
