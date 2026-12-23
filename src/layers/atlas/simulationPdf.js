/* ATLAS — livrable PDF minimal d'une simulation (étape 19).
 *
 * Module PUR sans dépendance : construit un PDF 1.4 valide (Helvetica
 * WinAnsi, texte + aperçu vectoriel) directement depuis `result` et son
 * modèle de rendu `result.rendu`. Aucun calcul métier n'est refait ici :
 * en-tête du cas, score, blocages chiffrés, légende, tableau classé, aperçu
 * et sources réelles sont repris tels quels.
 */
import { METRIQUES } from './simulationEngine.js';

const PAGE_W = 595;
const PAGE_H = 842;
const M = 40;
const BODY_W = PAGE_W - M * 2;
const RAD = Math.PI / 180;

function fmt(value, digits = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const factor = 10 ** digits;
  const text = String(Math.round(number * factor) / factor);
  return text.replace('.', ',');
}

function fmtInt(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return String(Math.round(number)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function latin1(value) {
  return String(value ?? '')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/€/g, 'EUR')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .split('')
    .map((char) => {
      if (char.charCodeAt(0) <= 255) return char;
      const folded = char.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const first = folded.charAt(0);
      return first && first.charCodeAt(0) <= 255 ? first : '?';
    })
    .join('');
}

function pdfString(value) {
  return `(${latin1(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[\r\n]+/g, ' ')})`;
}

function wrapText(value, maxChars) {
  const clean = latin1(value).replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  if (!maxChars || clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    let current = word;
    while (current.length > maxChars) {
      if (line) { lines.push(line); line = ''; }
      lines.push(current.slice(0, maxChars));
      current = current.slice(maxChars);
    }
    if (!line) line = current;
    else if (line.length + 1 + current.length <= maxChars) line += ` ${current}`;
    else { lines.push(line); line = current; }
  }
  if (line) lines.push(line);
  return lines;
}

function hexRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return [0.2, 0.5, 0.7];
  return [0, 2, 4].map((index) => Math.round((parseInt(clean.slice(index, index + 2), 16) / 255) * 1000) / 1000);
}

function createDocument() {
  const pages = [];
  let current = [];
  let y = PAGE_H - M;

  function add(op) { current.push(op); }
  function newPage() {
    current = [];
    pages.push(current);
    y = PAGE_H - M;
  }
  newPage();

  function ensure(height) {
    if (y - height < M + 16) newPage();
  }

  function text(value, { x = M, size = 9, bold = false, color = [0.08, 0.13, 0.17], leading = size + 3, maxWidth = BODY_W, moveY = true } = {}) {
    const maxChars = maxWidth ? Math.max(8, Math.floor(maxWidth / (size * 0.5))) : null;
    const lines = wrapText(value, maxChars);
    for (const line of lines) {
      ensure(leading);
      add(`BT ${color.join(' ')} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y.toFixed(1)} Td ${pdfString(line)} Tj ET`);
      if (moveY) y -= leading;
    }
  }

  function heading(title) {
    ensure(26);
    y -= 6;
    text(title, { size: 11, bold: true, color: [0.05, 0.28, 0.38], leading: 14 });
    add(`0.55 0.78 0.78 RG 0.6 w ${M} ${(y + 5).toFixed(1)} m ${PAGE_W - M} ${(y + 5).toFixed(1)} l S`);
    y -= 5;
  }

  function field(label, value, { bold = false, size = 9 } = {}) {
    text(`${label} : ${value ?? '—'}`, { bold, size, leading: size + 3 });
  }

  function swatch(x, yBase, color) {
    const rgb = hexRgb(color);
    add(`${rgb.join(' ')} rg ${x} ${(yBase - 2).toFixed(1)} 8 8 re f`);
  }

  function circleOp(cx, cy, r, { fill = null, stroke = null, lw = 0.8 } = {}) {
    if (!(r > 0)) return '';
    const k = 0.5522847498 * r;
    const ops = [];
    if (fill) ops.push(`${fill.join(' ')} rg`);
    if (stroke) ops.push(`${stroke.join(' ')} RG ${lw} w`);
    ops.push(`${(cx + r).toFixed(1)} ${cy.toFixed(1)} m`);
    ops.push(`${(cx + r).toFixed(1)} ${(cy + k).toFixed(1)} ${(cx + k).toFixed(1)} ${(cy + r).toFixed(1)} ${cx.toFixed(1)} ${(cy + r).toFixed(1)} c`);
    ops.push(`${(cx - k).toFixed(1)} ${(cy + r).toFixed(1)} ${(cx - r).toFixed(1)} ${(cy + k).toFixed(1)} ${(cx - r).toFixed(1)} ${cy.toFixed(1)} c`);
    ops.push(`${(cx - r).toFixed(1)} ${(cy - k).toFixed(1)} ${(cx - k).toFixed(1)} ${(cy - r).toFixed(1)} ${cx.toFixed(1)} ${(cy - r).toFixed(1)} c`);
    ops.push(`${(cx + k).toFixed(1)} ${(cy - r).toFixed(1)} ${(cx + r).toFixed(1)} ${(cy - k).toFixed(1)} ${(cx + r).toFixed(1)} ${cy.toFixed(1)} c`);
    ops.push(fill && stroke ? 'B' : fill ? 'f' : 'S');
    return ops.join('\n');
  }

  function preview(result) {
    const rendu = result?.rendu;
    const bbox = Array.isArray(result?.bbox) && result.bbox.length === 4 ? result.bbox.map(Number) : null;
    if (!rendu || !bbox || !bbox.every(Number.isFinite) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) return;
    const boxH = 165;
    ensure(boxH + 28);
    const topY = y - 4;
    const x0 = M;
    const bh = boxH;
    const by = topY - bh;
    const bw = BODY_W;
    const [w, s, e, n] = bbox;
    const spanLon = Math.max(1e-9, e - w);
    const spanLat = Math.max(1e-9, n - s);
    const X = (lon) => x0 + ((Number(lon) - w) / spanLon) * bw;
    const Y = (lat) => by + ((Number(lat) - s) / spanLat) * bh;
    add(`${x0} ${by.toFixed(1)} ${bw} ${bh} re 0.96 0.98 0.99 rg f 0.55 0.72 0.74 RG 0.7 w S`);
    const cells = Array.isArray(rendu.cellules) ? rendu.cellules : [];
    const mode = rendu.mode;
    if (mode === 'carte_choroplethe' || mode === 'heatmap') {
      for (const cell of cells) {
        if (!Array.isArray(cell.bbox)) continue;
        const rx = X(cell.bbox[0]);
        const ry = Y(cell.bbox[1]);
        const rw = Math.max(1, X(cell.bbox[2]) - rx);
        const rh = Math.max(1, Y(cell.bbox[3]) - ry);
        add(`${hexRgb(cell.couleur).join(' ')} rg ${rx.toFixed(1)} ${ry.toFixed(1)} ${rw.toFixed(1)} ${rh.toFixed(1)} re f`);
      }
    } else if (mode === 'cercles') {
      for (const circle of rendu.cercles || []) {
        add(circleOp(X(circle.lon), Y(circle.lat), 3 + 10 * (Number(circle.rayon_relatif) || 0), { fill: hexRgb(circle.couleur), stroke: [0.2, 0.3, 0.35], lw: 0.5 }));
      }
    } else if (mode === 'isochrones' && rendu.isochrones?.centre) {
      const centre = rendu.isochrones.centre;
      const midLat = (s + n) / 2;
      const kmWidth = Math.max(1e-6, spanLon * 111 * Math.cos(midLat * RAD));
      const pxPerKm = bw / kmWidth;
      for (const ring of rendu.isochrones.anneaux || []) {
        const radius = Math.min(bw, (Number(ring.rayon_km) || 0) * pxPerKm);
        if (radius > 0) add(circleOp(X(centre.lon), Y(centre.lat), radius, { stroke: [0.2, 0.5, 0.85], lw: 0.8 }));
      }
      add(circleOp(X(centre.lon), Y(centre.lat), 2.5, { fill: [0.85, 0.95, 1] }));
      for (const point of rendu.isochrones.points || []) {
        add(circleOp(X(point.lon), Y(point.lat), 2.2, { fill: point.anneau != null ? [0.3, 0.75, 0.45] : [0.95, 0.6, 0.25] }));
      }
    } else if (mode === 'reseau' && rendu.reseau) {
      const byId = new Map((rendu.reseau.noeuds || []).map((node) => [String(node.id), node]));
      for (const arc of rendu.reseau.arcs || []) {
        const a = byId.get(String(arc.de));
        const b = byId.get(String(arc.vers));
        if (!a || !b) continue;
        add(`0.25 0.55 0.7 RG 0.9 w ${X(a.lon).toFixed(1)} ${Y(a.lat).toFixed(1)} m ${X(b.lon).toFixed(1)} ${Y(b.lat).toFixed(1)} l S`);
      }
      for (const node of rendu.reseau.noeuds || []) {
        add(circleOp(X(node.lon), Y(node.lat), 2.5 + (Number(node.centralite) || 0) * 3, { fill: [0.25, 0.75, 0.65] }));
      }
    } else if (mode === 'tournee' && rendu.tournee) {
      const stops = rendu.tournee.arrets || [];
      if (stops.length > 1) {
        const coords = stops.map((stop) => `${X(stop.lon).toFixed(1)} ${Y(stop.lat).toFixed(1)}`);
        add(`0.85 0.55 0.1 RG 1.2 w ${coords[0]} m ${coords.slice(1).map((c) => `${c} l`).join(' ')} S`);
      }
      for (const stop of stops) add(circleOp(X(stop.lon), Y(stop.lat), 3, { fill: [0.95, 0.68, 0.15] }));
    } else {
      for (const cell of cells) add(circleOp(X(cell.lon), Y(cell.lat), 3, { fill: hexRgb(cell.couleur) }));
    }
    y = by - 12;
    text(`Aperçu du rendu ${mode} — ${fmtInt(cells.length)} maille(s) réelle(s)`, { size: 8, color: [0.35, 0.42, 0.46], leading: 10 });
  }

  function sectionScore(result) {
    const score = result?.score;
    if (!score) {
      text('Aucun score : la simulation est bloquée, aucun chiffre inventé.', { size: 9, bold: true, color: [0.55, 0.2, 0.15] });
      return;
    }
    text(`Score global : ${fmt(score.global, 1)} / 100 (max ${fmt(score.max, 1)}, min ${fmt(score.min, 1)})`, { size: 10, bold: true, leading: 14 });
    text(`Mailles réelles : ${fmtInt(score.mailles)} · conformité : ${score.conformes == null ? 'non mesurée (aucun seuil mesurable)' : `${fmtInt(score.conformes)} conforme(s)`} · mesuré le ${score.mesureLe || result?.mesureLe || '—'}`, { size: 8.5, leading: 12 });
    text(`Méthode : ${score.methode || '—'}`, { size: 8, leading: 11 });
    for (const crit of score.criteres || []) {
      if (crit.mesure) {
        const src = (crit.sources || []).map((entry) => `${entry.source || entry.couche}${entry.consulteLe ? ` (consulté le ${entry.consulteLe})` : ''}`).join(' ; ');
        text(`Critère ${crit.libelle || crit.metrique} · poids ${crit.poids} · ${crit.sens} · ${fmt(crit.min, 2)} à ${fmt(crit.max, 2)} ${crit.unite || ''} sur ${fmtInt(crit.valeurs)} maille(s) · part ${fmt((Number(crit.contribution) || 0) * 100, 1)} % · source : ${src || '—'}`, { size: 7.5, leading: 10, maxWidth: BODY_W - 4 });
      } else {
        text(`Critère ${crit.libelle || crit.metrique} · poids ${crit.poids} · NON MESURÉ — source manquante : ${crit.non_mesure?.source_manquante || '—'} · ne pèse pas`, { size: 7.5, leading: 10, maxWidth: BODY_W - 4 });
      }
    }
    const seuils = result?.totaux?.seuils || result?.rendu?.seuils;
    if (seuils) {
      text(`Seuils appliqués : ${fmtInt(seuils.appliques ?? 0)}/${fmtInt(seuils.testes ?? 0)} · conformité : ${seuils.statut === 'non_mesuree' || seuils.conformes == null ? 'non mesurée' : `${fmtInt(seuils.conformes)}/${fmtInt(seuils.jauge ?? 0)} maille(s) conforme(s)`}`, { size: 8.5, leading: 12 });
      const nonApplicables = Array.isArray(seuils.non_applicables) ? seuils.non_applicables : [];
      if (nonApplicables.length) {
        text(`Seuils non mesurés (déclarés) : ${nonApplicables.map((entry) => `${entry.cle}=${entry.seuil}`).join(', ')}`, { size: 8, color: [0.4, 0.35, 0.25], leading: 11 });
      }
    }
  }

  function sectionBlocages(result) {
    const blocages = Array.isArray(result?.blocages) ? result.blocages : [];
    if (!blocages.length) return;
    heading(result?.ok === false ? 'Simulation bloquée — blocages chiffrés et nommés' : 'Avertissements chiffrés');
    for (const entry of blocages) {
      text(`${entry.rang ?? '—'}. [${entry.code || 'blocage'}] ${entry.source || '—'} : ${entry.raison || '—'}`, { size: 8.5, bold: true, color: [0.45, 0.16, 0.12], leading: 11 });
      const chiffres = Object.entries(entry.chiffres || {}).map(([key, value]) => `${key}=${value ?? '—'}`).join(' · ');
      if (chiffres) text(chiffres, { size: 8, color: [0.35, 0.3, 0.28], leading: 10 });
    }
  }

  function sectionLegende(result) {
    const rendu = result?.rendu;
    if (!rendu) return;
    const classes = Array.isArray(rendu.legende?.classes) ? rendu.legende.classes : [];
    const hasExtra = rendu.mode === 'isochrones' || rendu.mode === 'tournee' || rendu.mode === 'reseau';
    if (!classes.length && !hasExtra) return;
    heading(`Légende — ${rendu.mode}`);
    if (rendu.legende?.titre) {
      const min = rendu.legende.min != null ? ` · min ${fmt(rendu.legende.min, 2)}` : '';
      const max = rendu.legende.max != null ? ` · max ${fmt(rendu.legende.max, 2)} ${rendu.legende.unite || ''}` : '';
      text(`${rendu.legende.titre}${min}${max}`, { size: 8.5, leading: 11 });
    }
    for (const entry of classes) {
      ensure(12);
      swatch(M + 2, y, entry.couleur);
      text(`${entry.libelle || 'Classe'} : ${fmtInt(entry.nombre ?? 0)} maille(s)`, { x: M + 16, size: 8, leading: 11 });
    }
    if (rendu.mode === 'isochrones' && rendu.isochrones?.anneaux) {
      for (const ring of rendu.isochrones.anneaux) {
        text(`- ${fmt(ring.minutes, 0)} min : rayon réel ${fmt(ring.rayon_km, 2)} km · ${fmtInt(ring.nombre)} maille(s) atteinte(s)`, { size: 8, leading: 11 });
      }
    }
    if (rendu.mode === 'tournee' && rendu.tournee) {
      text(`- Tournée : ${fmtInt(rendu.tournee.arrets?.length)} arrêts · ${fmt(rendu.tournee.distance_km, 2)} km · ${fmt(rendu.tournee.duree_min, 1)} min (matrice réelle)`, { size: 8, leading: 11 });
    }
    if (rendu.mode === 'reseau' && rendu.reseau) {
      text(`- Réseau : ${fmtInt(rendu.reseau.noeuds?.length)} nœuds · ${fmtInt(rendu.reseau.arcs?.length)} arcs · ${fmtInt(rendu.reseau.composantes?.length)} composante(s) · densité ${fmt(rendu.reseau.densite, 3)}`, { size: 8, leading: 11 });
    }
  }

  function sectionTableau(result) {
    const tableau = result?.tableau || result?.rendu?.tableau;
    const lignes = Array.isArray(tableau?.lignes) ? tableau.lignes : [];
    if (!lignes.length) return;
    heading(`Tableau classé (${fmtInt(lignes.length)} maille(s))`);
    const metricKeys = [...new Set(lignes.flatMap((row) => Object.keys(row.metriques || {})))].slice(0, 4);
    const header = ['Rang', 'Maille', 'Score', ...metricKeys.map((key) => METRIQUES[key]?.label || key), 'Seuils'].join(' | ');
    ensure(11);
    add(`0.9 0.95 0.96 rg ${M} ${(y - 3).toFixed(1)} ${BODY_W} 11 re f`);
    text(header, { x: M + 2, size: 7.5, bold: true, leading: 10, maxWidth: BODY_W - 4 });
    for (const row of lignes.slice(0, 14)) {
      const parts = [
        row.rang ?? '',
        String(row.libelle || row.id || '').slice(0, 34),
        fmt(row.score, 1),
        ...metricKeys.map((key) => `${fmt(row.metriques?.[key], 2)} ${METRIQUES[key]?.unite || ''}`.trim()),
        row.conforme === true ? 'conforme' : row.conforme === false ? 'non conforme' : 'non mesuré',
      ];
      text(parts.join(' | '), { x: M + 2, size: 7.5, leading: 10, maxWidth: BODY_W - 4 });
    }
    if (lignes.length > 14) {
      text(`… ${fmtInt(lignes.length - 14)} autre(s) maille(s) dans les exports CSV et GeoJSON.`, { x: M + 2, size: 7.5, color: [0.4, 0.44, 0.48], leading: 10 });
    }
  }

  function sectionSources(result) {
    const sources = Array.isArray(result?.sources) ? result.sources : [];
    if (!sources.length) return;
    heading('Sources réelles lues');
    for (const source of sources) {
      const parts = [
        `- ${source.couche || source.type || 'source'} (${source.type || 'route'})`,
        `${fmtInt(source.objetsLus ?? 0)} lus`,
        `${fmtInt(source.objets ?? 0)} retenus`,
        source.source || 'source non nommée',
      ];
      if (source.fallback) parts.push('repli local');
      if (source.note) parts.push(source.note);
      if (source.endpoint) parts.push(String(source.endpoint).slice(0, 72));
      text(parts.join(' · '), { size: 8, leading: 11 });
    }
  }

  function footer() {
    const total = pages.length;
    pages.forEach((ops, index) => {
      ops.push(`BT 0.42 0.47 0.5 rg /F1 7.5 Tf ${M} 22 Td ${pdfString(`ATLAS — sources réelles, aucun chiffre inventé — page ${index + 1}/${total}`)} Tj ET`);
    });
  }

  return { add, text, heading, field, ensure, preview, sectionScore, sectionBlocages, sectionLegende, sectionTableau, sectionSources, footer, pages: () => pages };
}

function assemblePdf(pages) {
  const count = pages.length;
  const totalObjects = 4 + count * 2;
  const objects = [];
  const kids = [];
  for (let i = 0; i < count; i += 1) kids.push(`${5 + i * 2} 0 R`);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${count} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((ops, index) => {
    const pageId = 5 + index * 2;
    const contentId = pageId + 1;
    const content = ops.join('\n');
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });
  let out = `%PDF-1.4\n%${String.fromCharCode(0xe2, 0xe3, 0xcf, 0xd3)}\n`;
  const offsets = [0];
  for (let index = 1; index <= totalObjects; index += 1) {
    offsets[index] = out.length;
    out += `${index} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = out.length;
  out += `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= totalObjects; index += 1) {
    out += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i += 1) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

export function buildSimulationPdf(result, { date = new Date() } = {}) {
  const doc = createDocument();
  const cas = result?.cas || {};
  const isoDate = date instanceof Date && Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
  doc.text('ATLAS — LIVRABLE DE SIMULATION', { size: 16, bold: true, color: [0.05, 0.25, 0.35], leading: 20 });
  doc.text('Moteur de simulation paramétrable — données réelles des routes ATLAS, aucun chiffre inventé', { size: 8.5, color: [0.35, 0.42, 0.46], leading: 12 });
  doc.heading('Cas et décision');
  doc.field('Cas', cas.id || 'paramètres libres', { bold: true, size: 10 });
  if (cas.client) doc.field('Client qui paie', cas.client);
  doc.field('Territoire', cas.territoire || result?.parametres?.zone || '—');
  if (result?.origine) {
    const origine = result.origine;
    const coords = Number.isFinite(Number(origine.lat)) && Number.isFinite(Number(origine.lon))
      ? ` (${Number(origine.lat).toFixed(4)}, ${Number(origine.lon).toFixed(4)})`
      : '';
    const parts = [
      origine.forme || 'point',
      origine.pays || null,
      origine.region || null,
      origine.source || origine.fournisseur || null,
      coords.trim() || null,
    ].filter(Boolean);
    doc.field('Origine géographique', parts.join(' · '), { size: 8.5 });
    if (origine.zoneEtude?.note) doc.text(origine.zoneEtude.note, { size: 8, color: [0.35, 0.42, 0.46], leading: 11 });
    if (origine.note) doc.text(origine.note, { size: 8, color: [0.4, 0.35, 0.25], leading: 11 });
  }
  doc.field('Type', `${result?.type || '—'} — ${result?.libelle || '—'}`);
  doc.field('Rendu', result?.rendu?.mode || '—');
  doc.field('Statut', result?.statut || (result?.ok === false ? 'bloque' : '—'));
  doc.field('Date de génération', isoDate.replace('T', ' ').slice(0, 19) + ' UTC');
  if (cas.decision) doc.text(`Décision : ${cas.decision}`, { size: 9, leading: 12 });
  if (cas.sortie) doc.text(`Sortie : ${cas.sortie}`, { size: 8.5, leading: 11 });
  if (cas.livrable) doc.text(`Livrable : ${cas.livrable}`, { size: 8.5, leading: 11 });
  if (cas.prix_indicatif) doc.field('Prix indicatif', cas.prix_indicatif, { size: 8.5 });
  doc.heading('Score et seuils');
  doc.sectionScore(result);
  if (result?.parametres?.critere_score) doc.field('Critère de score', result.parametres.critere_score, { size: 8.5 });
  doc.sectionBlocages(result);
  doc.heading('Carte / aperçu');
  doc.preview(result);
  doc.sectionLegende(result);
  doc.sectionTableau(result);
  doc.sectionSources(result);
  doc.heading('Mention des sources');
  doc.text('Chaque chiffre provient d’une route ATLAS réelle ou d’un calcul explicite sur ses objets. Les blocages sont numérotés, nommés et chiffrés ; aucune valeur n’est inventée.', { size: 8, color: [0.25, 0.32, 0.36], leading: 11 });
  doc.footer();
  return assemblePdf(doc.pages());
}
