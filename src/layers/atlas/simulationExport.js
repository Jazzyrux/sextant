/* ATLAS — exports CSV et livrable texte lisibles d'une simulation (pièce 2).
 *
 * Module PUR partagé par la route `/api/atlas/simulation` et les tests :
 * aucune règle d'export dupliquée dans le front (le panneau télécharge via
 * `?format=csv` ou `?format=texte`).
 */
import { METRIQUES } from './simulationEngine.js';
import { csvEscape } from './caseCatalogue.js';

function n(value, digits = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const factor = 10 ** digits;
  return String(Math.round(number * factor) / factor).replace('.', ',');
}

export function simulationFilename(result, format = 'csv', date = new Date()) {
  const iso = (date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date()).toISOString();
  const stamp = `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 16).replace(':', '')}`;
  const id = result?.cas?.id || result?.type || 'simulation';
  const extension = { texte: 'txt', geojson: 'geojson', pdf: 'pdf' }[format] || 'csv';
  return `atlas-simulation-${String(id).toLowerCase()}-${stamp}.${extension}`;
}

/** Ligne CSV d'une simulation : blocages d'abord, puis tableau classé. */
export function toSimulationCsv(result) {
  const columns = ['section', 'cas', 'type', 'rendu', 'rang', 'code', 'source', 'libelle', 'score', 'valeur', 'unite', 'conforme', 'details'];
  const lines = [columns.map(csvEscape).join(',')];
  const base = [result?.cas?.id || '', result?.type || '', result?.rendu?.mode || ''];
  const add = (row) => lines.push(row.map(csvEscape).join(','));
  for (const entry of result?.blocages || []) {
    add(['blocage', ...base, '', entry.code || '', entry.source || '', entry.raison || '', '', '', '', '',
      JSON.stringify(entry.chiffres || {})]);
  }
  for (const row of result?.tableau?.lignes || result?.rendu?.tableau?.lignes || []) {
    add(['resultat', ...base, row.rang, '', '', row.libelle || row.id || '', row.score ?? '', row.valeur ?? '', row.unite || '', row.conforme === true ? 'oui' : row.conforme === false ? 'non' : 'non mesuré',
      JSON.stringify(row.metriques || {})]);
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** Livrable texte lisible : score, seuils, sources réelles, classement, blocages. */
export function toSimulationText(result) {
  const out = [];
  const cas = result?.cas;
  out.push('ATLAS — LIVRABLE DE SIMULATION');
  out.push('==============================');
  out.push(`Cas : ${cas?.id || 'paramètres libres'}`);
  if (cas?.decision) out.push(`Décision : ${cas.decision}`);
  out.push(`Type : ${result?.type || '—'} — ${result?.libelle || '—'}`);
  out.push(`Zone : ${result?.parametres?.zone || '—'}${result?.parametres?.niveau ? ` (${result.parametres.niveau})` : ''}`);
  if (result?.origine) {
    const origine = result.origine;
    const coords = Number.isFinite(Number(origine.lat)) && Number.isFinite(Number(origine.lon))
      ? ` (${Number(origine.lat).toFixed(4)}, ${Number(origine.lon).toFixed(4)})` : '';
    out.push(`Origine : ${[origine.forme, origine.pays, origine.region, origine.source || origine.fournisseur].filter(Boolean).join(' · ')}${coords}`);
    if (origine.note) out.push(`  Note d’origine : ${origine.note}`);
  }
  out.push(`Rendu : ${result?.rendu?.mode || '—'}`);
  out.push(`Statut : ${result?.statut || '—'}`);
  out.push('');
  if (result?.score) {
    const score = result.score;
    out.push(`Score global : ${n(score.global)} / 100 (max ${n(score.max)}, min ${n(score.min)}) · mesuré le ${score.mesureLe || result.mesureLe || '—'}`);
    out.push(`Mailles : ${score.mailles} · conformité : ${score.conformes == null ? 'non mesurée (aucun seuil mesurable)' : `${score.conformes} conforme(s)`}`);
    if (score.methode) out.push(`Méthode : ${score.methode}`);
    for (const crit of score.criteres || []) {
      if (crit.mesure) {
        const src = (crit.sources || []).map((entry) => `${entry.source || entry.couche}${entry.consulteLe ? ` (consulté le ${entry.consulteLe})` : ''}`).join(' ; ');
        out.push(`  - critère ${crit.libelle || crit.metrique} (poids ${crit.poids}, ${crit.sens}) : ${n(crit.min, 2)} à ${n(crit.max, 2)} ${crit.unite || ''} sur ${crit.valeurs} maille(s) · part ${n((Number(crit.contribution) || 0) * 100, 1)} % · source : ${src || '—'}`);
      } else {
        out.push(`  - critère ${crit.libelle || crit.metrique} (poids ${crit.poids}) : NON MESURÉ — source manquante : ${crit.non_mesure?.source_manquante || '—'} ; ne pèse pas`);
      }
    }
    if (score.conformite?.libelle) out.push(`Conformité : ${score.conformite.libelle}`);
  }
  if (result?.parametres?.critere_score) out.push(`Critère de score : ${result.parametres.critere_score}`);
  const seuils = Object.entries(result?.parametres?.seuils || {});
  out.push(seuils.length ? `Seuils du cas : ${seuils.map(([k, v]) => `${k}=${v}`).join(', ')}` : 'Seuils : aucun');
  const resumeSeuils = result?.totaux?.seuils || result?.rendu?.seuils;
  if (resumeSeuils) {
    out.push(`Seuils appliqués : ${resumeSeuils.appliques || 0}/${resumeSeuils.testes || 0} · mailles conformes ${resumeSeuils.conformes ?? '—'}/${resumeSeuils.jauge ?? '—'}`);
    for (const entry of resumeSeuils.non_applicables || []) {
      out.push(`  - seuil non mesuré : ${entry.cle}=${entry.seuil} — source manquante : ${entry.source_manquante || '—'}`);
    }
  }
  out.push('');
  if (result?.blocages?.length) {
    out.push('Blocages chiffrés et nommés');
    out.push('----------------------------');
    for (const entry of result.blocages) {
      out.push(`${entry.rang || '—'}. [${entry.code || 'blocage'}] ${entry.source || '—'} : ${entry.raison || '—'}`);
      out.push(`   ${Object.entries(entry.chiffres || {}).map(([k, v]) => `${k}=${v ?? '—'}`).join(' · ')}`);
    }
    out.push('');
  }
  if (result?.sources?.length) {
    out.push('Sources réelles lues');
    out.push('--------------------');
    for (const source of result.sources) {
      out.push(`- ${source.couche} (${source.type}) : ${source.objetsLus} lus, ${source.objets} retenus · ${source.source || 'source non nommée'}${source.fallback ? ' · repli local' : ''}${source.note ? ` — ${source.note}` : ''}`);
    }
    out.push('');
  }
  if (Array.isArray(result?.etranger?.substitutions) && result.etranger.substitutions.length) {
    out.push('Substitutions ouvertes (hors France)');
    out.push('-----------------------------------');
    for (const substitution of result.etranger.substitutions) {
      const nature = substitution.type === 'officielle' ? 'source officielle' : 'repli OSM (mesure réelle, pas un acte officiel)';
      const url = substitution.url || substitution.sourceUrl || substitution.datasetUrl || substitution.endpoint || null;
      out.push(`- ${substitution.couche} : ${nature} · ${substitution.source}${url ? ` · ${url}` : ''} · ${substitution.origine} · ${substitution.licence || substitution.license || '—'}`);
    }
    out.push('');
  }
  const lignes = result?.tableau?.lignes || result?.rendu?.tableau?.lignes || [];
  if (lignes.length) {
    out.push('Classement des mailles');
    out.push('----------------------');
    const metricKeys = Object.keys(lignes[0]?.metriques || {});
    out.push(['Rang', 'Maille', 'Score', ...metricKeys, 'Seuils'].join(' | '));
    for (const row of lignes.slice(0, 20)) {
      out.push([
        row.rang,
        row.libelle || row.id,
        n(row.score),
        ...metricKeys.map((key) => `${n(row.metriques?.[key], 2)} ${METRIQUES[key]?.unite || ''}`.trim()),
        row.conforme === true ? 'conforme' : row.conforme === false ? 'non conforme' : 'non mesuré',
      ].join(' | '));
    }
    if (lignes.length > 20) out.push(`… ${lignes.length - 20} autres mailles dans l’export CSV.`);
    out.push('');
  }
  if (result?.rendu?.isochrones?.anneaux?.length) {
    out.push('Isochrones (matrice de trajet réelle)');
    out.push('--------------------------------------');
    for (const ring of result.rendu.isochrones.anneaux) {
      out.push(`- ${n(ring.minutes, 0)} min : rayon réel ${n(ring.rayon_km, 2)} km · ${ring.nombre} maille(s) atteinte(s)`);
    }
    out.push('');
  }
  if (result?.rendu?.tournee?.arrets?.length) {
    const tour = result.rendu.tournee;
    out.push('Tournée ordonnée (matrice de trajet réelle)');
    out.push('--------------------------------------------');
    out.push(`Distance totale : ${n(tour.distance_km, 2)} km · durée totale : ${n(tour.duree_min)} min`);
    for (const stop of tour.arrets) out.push(`${stop.ordre}. ${stop.libelle} (${stop.lat}, ${stop.lon})`);
    out.push('');
  }
  if (result?.rendu?.reseau?.arcs?.length) {
    const net = result.rendu.reseau;
    out.push('Réseau');
    out.push('-------');
    out.push(`${net.noeuds.length} nœuds · ${net.arcs.length} arcs · ${net.composantes.length} composante(s) · densité ${net.densite}`);
    for (const arc of net.arcs.slice(0, 20)) out.push(`- ${arc.de} → ${arc.vers} : ${n(arc.distance_km, 2)} km`);
    out.push('');
  }
  out.push('Aucun chiffre inventé : chaque valeur vient d’une route ATLAS réelle ou d’un calcul explicite sur ses objets.');
  return out.join('\n');
}
