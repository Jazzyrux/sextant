/**
 * `apprentissages` — la seule partie inscriptible du coffre `obsidian/`.
 *
 * Une entrée est un fichier NEUF sous `obsidian/apprentissages/`. Le module
 * n'ouvre jamais un fichier existant en écriture (`flag: 'wx'`), n'écrit jamais
 * hors du dossier (tout chemin qui en sort est refusé, `..` compris) et refuse
 * une entrée vide ou un type inconnu. `00-index.md` est régénéré après chaque
 * écriture par la même fonction que la commande `apprentissages-index.mjs`.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { COFFRE, enteteYaml } from './coffre.mjs';

export const DOSSIER = 'apprentissages';
export const INDEX = '00-index.md';
export const TYPES = ['decision', 'best_practice', 'piege', 'fait_verifie', 'fait_non_verifie'];
export const COMMANDE = 'node mcp/sextant-3d/apprentissages-index.mjs';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const BLOC = /^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/;

const sansAccents = (texte) => texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Dossier d'écriture, `obsidian/apprentissages/`. */
export function dossier(racine) {
  return path.join(racine, COFFRE, DOSSIER);
}

/**
 * Résout un nom sous `apprentissages/`. Rend `null` pour tout ce qui sort du
 * dossier : chemin absolu, lettre de lecteur, `..`, extension autre que `.md`.
 */
export function resoudre(racine, nom) {
  if (typeof nom !== 'string') return null;
  const propre = nom.trim().replace(/\\/g, '/');
  if (!propre || propre.startsWith('/') || /^[a-zA-Z]:/.test(propre)) return null;
  const base = path.resolve(dossier(racine));
  const cible = path.resolve(base, propre);
  if (!cible.startsWith(base + path.sep) || !cible.endsWith('.md')) return null;
  return cible;
}

/** Wikilien normalisé : `[[a/b|titre]]` devient `a/b` ; jamais de `.md`. */
export function wikilien(note) {
  return String(note ?? '')
    .trim()
    .replace(/^\[\[/, '')
    .replace(/\]\]$/, '')
    .replace(/\\/g, '/')
    .replace(/^\//, '')
    .replace(/\.md$/, '')
    .split('|')[0]
    .trim();
}

const slug = (sujet) =>
  sansAccents(sujet)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'entree';

const yaml = (valeur) => `"${String(valeur).replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim()}"`;

function lireNotes(notes) {
  const brut = Array.isArray(notes) ? notes : typeof notes === 'string' ? notes.split(',') : [];
  const liens = [];
  for (const element of brut) {
    const note = wikilien(element);
    if (!note) return { erreur: 'wikilien vide : une note concernée est obligatoire' };
    if (note.split('/').includes('..')) return { erreur: `chemin de note refusé : ${String(element)}` };
    liens.push(note);
  }
  return { liens: [...new Set(liens)] };
}

function texteEntree({ jour, session, sujet, type, liens, source, contenu }) {
  const lignes = [
    '---',
    `date: ${jour}`,
    `session: ${yaml(session)}`,
    `sujet: ${yaml(sujet)}`,
    `type: ${type}`,
    `notes: ${yaml(liens.map((note) => `[[${note}]]`).join(', '))}`,
  ];
  if (source) lignes.push(`source: ${yaml(source)}`);
  lignes.push('statut: apprentissage', '---', '', `# ${sujet.trim()}`, '', contenu.trim(), '');
  return lignes.join('\n');
}

/**
 * Écrit une entrée neuve. Refuse ce qui n'en est pas une :
 * sujet vide, contenu vide, type inconnu, session absente, aucune note liée.
 */
export function apprendre(racine, { sujet, contenu, type, session, notes, source, date } = {}) {
  if (typeof sujet !== 'string' || !sujet.trim()) {
    return { etat: 'refus', erreur: 'sujet vide : une entrée sans sujet est refusée' };
  }
  if (typeof contenu !== 'string' || !contenu.trim()) {
    return { etat: 'refus', erreur: 'entrée vide : le contenu est obligatoire' };
  }
  if (!TYPES.includes(type)) {
    return { etat: 'refus', erreur: `type inconnu : ${String(type)} (attendus : ${TYPES.join(', ')})` };
  }
  if (typeof session !== 'string' || !session.trim()) {
    return { etat: 'refus', erreur: 'session manquante : indiquer le chat ou la session d’origine' };
  }
  const lu = lireNotes(notes);
  if (lu.erreur) return { etat: 'refus', erreur: lu.erreur };
  if (!lu.liens.length) {
    return { etat: 'refus', erreur: 'au moins un wikilien de note concernée est obligatoire' };
  }
  const jour = date === undefined ? new Date().toISOString().slice(0, 10) : String(date);
  if (!DATE.test(jour)) return { etat: 'refus', erreur: `date invalide : ${jour} (attendu AAAA-MM-JJ)` };

  const texte = texteEntree({ jour, session, sujet, type, liens: lu.liens, source, contenu });
  mkdirSync(dossier(racine), { recursive: true });
  const base = `${jour}-${slug(sujet)}`;
  for (let essai = 1; essai <= 500; essai += 1) {
    const nom = essai === 1 ? `${base}.md` : `${base}-${essai}.md`;
    const cible = resoudre(racine, nom);
    if (!cible) return { etat: 'refus', erreur: `chemin hors de ${DOSSIER}/ : ${nom}` };
    try {
      writeFileSync(cible, texte, { encoding: 'utf8', flag: 'wx' });
      const index = ecrireIndex(racine);
      return {
        etat: 'ok',
        ecrit: true,
        fichier: `${COFFRE}/${DOSSIER}/${nom}`,
        date: jour,
        type,
        notes: lu.liens,
        octets: Buffer.byteLength(texte, 'utf8'),
        index: index.fichier,
      };
    } catch (cause) {
      if (cause?.code === 'EEXIST') continue;
      throw cause;
    }
  }
  return { etat: 'refus', erreur: `aucun nom libre pour ${base} (500 essais)` };
}

function lireUneEntree(racine, nom) {
  const cible = resoudre(racine, nom);
  if (!cible) return null;
  let texte;
  try {
    texte = readFileSync(cible, 'utf8');
  } catch {
    return null;
  }
  const entete = enteteYaml(texte) ?? {};
  if (!TYPES.includes(entete.type)) return null;
  const corps = texte.replace(BLOC, '');
  const extrait =
    corps
      .split('\n')
      .map((ligne) => ligne.trim())
      .find((ligne) => ligne && !ligne.startsWith('#')) ?? '';
  return {
    fichier: `${COFFRE}/${DOSSIER}/${nom}`,
    date: entete.date ?? null,
    session: entete.session ?? null,
    sujet: entete.sujet ?? null,
    type: entete.type,
    notes: String(entete.notes ?? '')
      .split(',')
      .map((note) => wikilien(note))
      .filter(Boolean),
    source: entete.source ?? null,
    extrait: extrait.slice(0, 240),
  };
}

/** Toutes les entrées valides, triées (date décroissante, puis fichier). */
export function entrees(racine) {
  let noms;
  try {
    noms = readdirSync(dossier(racine), { withFileTypes: true });
  } catch (cause) {
    if (cause?.code === 'ENOENT' || cause?.code === 'ENOTDIR') return { valides: [], ignorees: [] };
    throw cause;
  }
  const valides = [];
  const ignorees = [];
  for (const entree of noms) {
    if (!entree.isFile() || !entree.name.endsWith('.md') || entree.name === INDEX) continue;
    const lu = lireUneEntree(racine, entree.name);
    if (lu) valides.push(lu);
    else ignorees.push(`${COFFRE}/${DOSSIER}/${entree.name}`);
  }
  valides.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.fichier).localeCompare(String(b.fichier)));
  return { valides, ignorees: ignorees.sort() };
}

function tableau(liste) {
  if (!liste.length) return ['_Aucune entrée._'];
  const lignes = ['| Date | Type | Sujet | Session | Notes | Fichier |', '| --- | --- | --- | --- | --- | --- |'];
  for (const entree of liste) {
    const sujet = String(entree.sujet ?? '').replace(/\|/g, '\\|');
    const session = String(entree.session ?? '').replace(/\|/g, '\\|');
    const notes = entree.notes.length ? entree.notes.map((note) => `[[${note}]]`).join(' ') : '—';
    lignes.push(`| ${entree.date ?? '—'} | ${entree.type} | ${sujet} | ${session} | ${notes} | [[apprentissages/${entree.fichier.split('/').pop().replace(/\.md$/, '')}]] |`);
  }
  return lignes;
}

/** Construit le texte de `00-index.md` à partir du disque. Rend `{ texte, total, ignorees }`. */
export function construireIndex(racine) {
  const { valides, ignorees } = entrees(racine);
  const lignes = [
    '# Index des apprentissages',
    '',
    '> Fichier tenu à jour par une commande. Ne pas modifier à la main :',
    `> \`${COMMANDE}\` le régénère, et \`coffre_apprendre\` l’appelle après chaque écriture.`,
    '',
    `Entrées : ${valides.length}. Types : ${TYPES.map((type) => `${type} (${valides.filter((entree) => entree.type === type).length})`).join(', ')}.`,
    '',
  ];
  for (const type of TYPES) {
    lignes.push(`## ${type}`, '', ...tableau(valides.filter((entree) => entree.type === type)), '');
  }
  lignes.push('## Fichiers ignorés', '');
  if (ignorees.length) {
    lignes.push('Fichiers du dossier qui ne sont pas des entrées (`type` absent ou hors liste) :', '');
    for (const fichier of ignorees) lignes.push(`- \`${fichier}\``);
  } else {
    lignes.push('_Aucun._');
  }
  lignes.push('');
  return { texte: lignes.join('\n'), total: valides.length, ignorees };
}

/** Écrit `obsidian/apprentissages/00-index.md`. Rend le compte des entrées. */
export function ecrireIndex(racine) {
  const construit = construireIndex(racine);
  const cible = path.join(dossier(racine), INDEX);
  mkdirSync(dossier(racine), { recursive: true });
  writeFileSync(cible, construit.texte, 'utf8');
  return {
    etat: 'ok',
    fichier: `${COFFRE}/${DOSSIER}/${INDEX}`,
    total: construit.total,
    ignorees: construit.ignorees.length,
    octets: Buffer.byteLength(construit.texte, 'utf8'),
  };
}

/** Vrai si le fichier sur disque est déjà celui que la commande écrirait. */
export function indexAJour(racine) {
  let actuel;
  try {
    actuel = readFileSync(path.join(dossier(racine), INDEX), 'utf8');
  } catch (cause) {
    if (cause?.code === 'ENOENT') return false;
    throw cause;
  }
  return actuel === construireIndex(racine).texte;
}

/**
 * Relit les entrées, avec filtres. `type` hors liste et date mal formée sont
 * refusés ; `depuis` et `jusqua` sont inclusifs et comparés en AAAA-MM-JJ.
 */
export function listerApprentissages(racine, { type, depuis, jusqua, limite = 50 } = {}) {
  if (type !== undefined && !TYPES.includes(type)) {
    return { etat: 'refus', erreur: `type inconnu : ${String(type)} (attendus : ${TYPES.join(', ')})`, types: TYPES };
  }
  for (const [nom, valeur] of [['depuis', depuis], ['jusqua', jusqua]]) {
    if (valeur !== undefined && !DATE.test(String(valeur))) {
      return { etat: 'refus', erreur: `date ${nom} invalide : ${String(valeur)} (attendu AAAA-MM-JJ)` };
    }
  }
  const plafond = Number.isInteger(limite) ? Math.max(1, Math.min(limite, 200)) : 50;
  const { valides, ignorees } = entrees(racine);
  const gardees = valides.filter((entree) => {
    if (type && entree.type !== type) return false;
    if (depuis && String(entree.date ?? '') < String(depuis)) return false;
    if (jusqua && String(entree.date ?? '') > String(jusqua)) return false;
    return true;
  });
  return {
    etat: 'ok',
    dossier: `${COFFRE}/${DOSSIER}`,
    filtre: { type: type ?? null, depuis: depuis ?? null, jusqua: jusqua ?? null },
    total: gardees.length,
    rendues: Math.min(gardees.length, plafond),
    entrees: gardees.slice(0, plafond),
    tronque: gardees.length > plafond,
    ignorees,
    index_a_jour: indexAJour(racine),
  };
}
