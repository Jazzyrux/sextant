#!/usr/bin/env node
/**
 * `sextant-3d` — an MCP server for the agent, not for the product.
 *
 * JSON-RPC 2.0, one message per line, diagnostics on stderr only. It exposes
 * the front-end library of `src/ui/bibliotheque/`, a headless 3D render of a
 * Revit bridge's published geometry, and the Obsidian vault of the project
 * (`obsidian/`). Zero dependencies: it runs on the Node that already runs the
 * checkout.
 *
 *   node mcp/sextant-3d/server.mjs [--root <checkout>] [--base <bridge url>]
 *
 * The client that should use it is configured in `.mcp.json` at the root.
 *
 * WRITABLE VAULT, ONE CORNER: `obsidian/volumes/` and the root documents are
 * read-only. `coffre_apprendre` writes new entries under
 * `obsidian/apprentissages/` only, never over an existing file.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

import { TYPES as TYPES_APPRENTISSAGE, apprendre, listerApprentissages } from './apprentissages.mjs';
import { lireEntree, listerBibliotheque } from './bibliotheque.mjs';
import { interrogerModelePersonnel, lireFicheModelePersonnel } from './modelePersonnel.mjs';
import { DOCUMENTS, chercher, lireContexte, lireDocument, lireIndex, lireNote, listerTachesGlobales } from './coffre.mjs';
import { PRIMITIVES_TEST } from './primitives.mjs';
import { rendreIsometrique } from './projection.mjs';
import { BASE_DEFAUT, PROTOCOLE, lireGeometrie } from './revit.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const valeurDe = (drapeau, defaut) => {
  const index = args.indexOf(drapeau);
  return index >= 0 && args[index + 1] ? args[index + 1] : defaut;
};
const RACINE = path.resolve(
  valeurDe('--root', process.env.SEXTANT_ROOT || path.resolve(ICI, '..', '..')),
);
const BASE = valeurDe('--base', process.env.SEXTANT_REVIT_MCP_URL || BASE_DEFAUT);
const NOM = 'sextant-3d';
const VERSION = '1.0.0';

const log = (ligne) => process.stderr.write(`[${NOM}] ${ligne}\n`);

// ---------------------------------------------------------------- tools

const OUTILS = [
  {
    name: 'coffre_contexte',
    title: 'Contexte du projet ATLAS / STARNET (point d’entrée)',
    description:
      'Point d’entrée du coffre : lit obsidian/CONTEXTE.md, le contexte du projet et l’état des six volumes. À appeler en premier quand une session reprend ATLAS / STARNET ; il évite d’ouvrir les 112 notes. Statuts : ok, absente.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => lireContexte(RACINE),
  },
  {
    name: 'coffre_index',
    title: 'Index global du coffre',
    description:
      'Lit obsidian/INDEX.md : les six volumes, leurs pages et leurs comptes, plus les neuf thèmes transverses. À appeler quand on cherche où une question est traitée, ou la liste des notes d’un thème. Statuts : ok, absente.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => lireIndex(RACINE),
  },
  {
    name: 'coffre_chercher',
    title: 'Chercher dans les notes du coffre',
    description:
      'Cherche une chaîne dans toutes les notes .md du coffre, sans tenir compte de la casse ni des accents, et rend la note, la ligne et un extrait. À appeler quand on ne connaît pas la note exacte (sigle, chiffre, nom) ; restreindre avec volume ("vol-05"). motEntier=true pour un sigle ("GUE" ne prend alors plus « distinguer »). Statut : ok, refus.',
    inputSchema: {
      type: 'object',
      properties: {
        requete: { type: 'string', minLength: 1, description: 'Chaîne cherchée, par exemple « commercialisation » ou « GUE ».' },
        volume: { type: 'string', description: 'Limite la recherche à volumes/<volume>/ (par exemple vol-05).' },
        limite: { type: 'integer', minimum: 1, maximum: 100, description: 'Nombre de résultats rendus (défaut 20).' },
        motEntier: { type: 'boolean', description: 'Ne garder que les mots entiers (utile pour un sigle).' },
      },
      required: ['requete'],
      additionalProperties: false,
    },
    run: ({ requete, volume, limite, motEntier }) => chercher(RACINE, { requete, volume, limite, motEntier }),
  },
  {
    name: 'coffre_lire_note',
    title: 'Lire une note du coffre',
    description:
      'Lit une note précise par son chemin relatif au coffre, par exemple « volumes/vol-05/08-commercialisation-evolue-produit ». Rend l’en-tête YAML et le texte. À appeler quand le chemin vient de l’index ou d’une recherche. Statuts : ok, inconnu (+ suggestions), refus.',
    inputSchema: {
      type: 'object',
      properties: { note: { type: 'string', minLength: 1, description: 'Chemin relatif au coffre, avec ou sans .md.' } },
      required: ['note'],
      additionalProperties: false,
    },
    run: ({ note }) => lireNote(RACINE, { note }),
  },
  {
    name: 'coffre_taches_globales',
    title: 'Lister les 52 actions globales',
    description:
      'Lit obsidian/TACHES-GLOBALES.md et rend les 52 actions consolidées, groupées par thème A–J, avec leur code et leur texte. À appeler pour planifier ou vérifier une tâche ; filtrer avec theme ("A" ou "Autorisation et mandats"). Statuts : ok, inconnu, absente.',
    inputSchema: {
      type: 'object',
      properties: { theme: { type: 'string', description: 'Code ou titre du thème (A à J).' } },
      additionalProperties: false,
    },
    run: ({ theme }) => listerTachesGlobales(RACINE, { theme }),
  },
  {
    name: 'coffre_apprendre',
    title: 'Écrire un apprentissage dans le coffre',
    description:
      'Écrit une entrée NEUVE dans obsidian/apprentissages/ : une décision, une bonne pratique, un piège, un fait vérifié ou un fait non vérifié, avec sa session d’origine, son sujet, son type, ses wikilinks et sa source. Refuse une entrée vide, un type inconnu, une session absente et tout chemin hors du dossier. N’écrase jamais un fichier existant : un second appel crée un second fichier. Met obsidian/apprentissages/00-index.md à jour. Jamais d’écriture dans volumes/.',
    inputSchema: {
      type: 'object',
      properties: {
        sujet: { type: 'string', minLength: 1, description: 'Sujet de l’entrée, une phrase courte.' },
        contenu: { type: 'string', minLength: 1, description: 'Le corps de l’entrée : le fait, la décision, le piège, en clair.' },
        type: { type: 'string', enum: TYPES_APPRENTISSAGE, description: 'decision, best_practice, piege, fait_verifie ou fait_non_verifie.' },
        session: { type: 'string', minLength: 1, description: 'Chat ou session d’origine, par exemple « chat étude vol-05 ».' },
        notes: {
          type: 'array',
          minItems: 1,
          items: { type: 'string', minLength: 1 },
          description: 'Notes concernées, en wikilinks ou chemins relatifs au coffre (par exemple volumes/vol-05/04-agents-permanents-mandats).',
        },
        source: { type: 'string', description: 'Source de l’affirmation : note et page, commit, commande. Vidée, elle laisse la source absente.' },
        date: { type: 'string', description: 'Date AAAA-MM-JJ ; par défaut, le jour courant.' },
      },
      required: ['sujet', 'contenu', 'type', 'session', 'notes'],
      additionalProperties: false,
    },
    run: ({ sujet, contenu, type, session, notes, source, date }) =>
      apprendre(RACINE, { sujet, contenu, type, session, notes, source, date }),
  },
  {
    name: 'coffre_apprentissages',
    title: 'Relire les apprentissages',
    description:
      'Relit les entrées de obsidian/apprentissages/ : date, session, sujet, type, notes liées, source et un extrait. Filtre par type et par période (depuis, jusqua, bornes incluses AAAA-MM-JJ). Rend aussi l’état de 00-index.md et les fichiers du dossier qui ne sont pas des entrées. Statuts : ok, refus.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: TYPES_APPRENTISSAGE, description: 'Ne garder qu’un type.' },
        depuis: { type: 'string', description: 'Date de début incluse, AAAA-MM-JJ.' },
        jusqua: { type: 'string', description: 'Date de fin incluse, AAAA-MM-JJ.' },
        limite: { type: 'integer', minimum: 1, maximum: 200, description: 'Nombre d’entrées rendues (défaut 50).' },
      },
      additionalProperties: false,
    },
    run: ({ type, depuis, jusqua, limite }) => listerApprentissages(RACINE, { type, depuis, jusqua, limite }),
  },
  {
    name: 'atlas_modele_personnel',
    title: 'Modèle personnel ATLAS — proposer outil, couche et paramètres',
    description:
      'Interroge le modèle personnel ATLAS entraîné sur les catalogues réels (politique d’appel d’outils : outil, couche, paramètres) et rend une proposition avec confiance par tête et alternatives. Le modèle connaît les familles d’outils ATLAS (recherche de couches et sources, lecture zone/WFS, simulation, géocodage, référentiels, actions carte). Si le modèle est indisponible ou si la confiance est sous le seuil, la réponse porte repli:true et un conseil ; elle ne bloque jamais et invite à poursuivre avec les outils ordinaires. Aucune réponse n’est écrite en dur dans le serveur.',
    inputSchema: {
      type: 'object',
      properties: {
        demande: { type: 'string', minLength: 1, description: 'Demande de l’utilisateur en langage naturel.' },
        seuil_confiance: { type: 'number', minimum: 0, maximum: 1, description: 'Seuil de confiance globale 0 à 1 (défaut 0,45).' },
      },
      required: ['demande'],
      additionalProperties: false,
    },
    run: ({ demande, seuil_confiance }) => interrogerModelePersonnel(RACINE, { demande, seuilConfiance: seuil_confiance }),
  },
  {
    name: 'bibliotheque_lister',
    title: 'Lister la bibliothèque front',
    description:
      'Scanne src/ui/bibliotheque/ sur le disque et rend chaque composant (.vue) et chaque objet (.js) : nom, catégorie, fichier, lignes, octets. Ne charge rien, ne suppose rien : un dossier absent est rendu { etat: "absente" }.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => listerBibliotheque(RACINE),
  },
  {
    name: 'bibliotheque_lire',
    title: 'Lire un composant ou un objet',
    description:
      'Rend le source d’une entrée de la bibliothèque par son nom (insensible à la casse et aux accents, "CarteStatut" comme "carte-statut"). Un nom inconnu est refusé avec des suggestions.',
    inputSchema: {
      type: 'object',
      properties: { nom: { type: 'string', minLength: 1, description: 'Nom du composant ou de l’objet.' } },
      required: ['nom'],
      additionalProperties: false,
    },
    run: ({ nom }) => lireEntree(RACINE, nom),
  },
  {
    name: 'revit_geometrie_lire',
    title: 'Lire la géométrie d’un pont Revit',
    description:
      'Ouvre une session MCP vers un pont Revit (streamable HTTP), liste ses outils, appelle son outil de géométrie et rend les primitives publiées. Statuts : ok, injoignable, sans-geometrie, erreur. Aucune coordonnée n’est inventée.',
    inputSchema: {
      type: 'object',
      properties: {
        base: { type: 'string', description: 'URL MCP du pont, chemin /mcp inclus.' },
        limite: { type: 'integer', minimum: 1, maximum: 20000, description: 'Plafond de lignes demandé au pont.' },
      },
      additionalProperties: false,
    },
    run: ({ base, limite }) => lireGeometrie({ base: base ?? BASE, limite }),
  },
  {
    name: 'revit_rendre_3d',
    title: 'Rendre un modèle Revit en 3D (SVG)',
    description:
      'Projette les primitives d’un pont Revit (source "pont") ou le jeu de test local (source "fixture", un bâtiment synthétique étiqueté comme tel) en projection isométrique, écrit le SVG et rend les comptes. Un pont injoignable ou sans géométrie ne produit aucun volume : le statut est rendu tel quel.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: ['pont', 'fixture'], description: 'Origine des primitives.' },
        base: { type: 'string', description: 'URL MCP du pont quand source = "pont".' },
        sortie: { type: 'string', description: 'Chemin du SVG, relatif à la racine du dépôt.' },
        largeur: { type: 'integer', minimum: 320, maximum: 4096 },
        hauteur: { type: 'integer', minimum: 240, maximum: 4096 },
        titre: { type: 'string', description: 'Titre du rendu.' },
      },
      additionalProperties: false,
    },
    run: async ({ source = 'fixture', base, sortie = 'artifacts/revit-3d.svg', largeur, hauteur, titre }) => {
      let primitives;
      let sources;
      let etatPont = null;
      if (source === 'pont') {
        const lecture = await lireGeometrie({ base: base ?? BASE });
        if (lecture.etat !== 'ok') return { etat: lecture.etat, lecture, rendu: null };
        primitives = lecture.primitives;
        sources = [`pont:${lecture.base}`];
        etatPont = lecture;
      } else {
        primitives = PRIMITIVES_TEST;
        sources = ['fixture'];
      }
      const rendu = rendreIsometrique(primitives, { largeur, hauteur, titre, sources, note: source === 'fixture'
        ? 'Maquette de test synthétique — pas un modèle Revit.'
        : 'Volumes tels que publiés par le pont — aucune coordonnée inventée.' });

      const cible = path.resolve(RACINE, sortie);
      if (cible !== RACINE && !cible.startsWith(RACINE + path.sep)) {
        return { etat: 'refus', erreur: `sortie hors du dépôt : ${sortie}`, rendu: null };
      }
      mkdirSync(path.dirname(cible), { recursive: true });
      writeFileSync(cible, rendu.svg, 'utf8');
      return {
        etat: 'ok',
        sources,
        sortie: path.relative(RACINE, cible).split(path.sep).join('/'),
        octets: Buffer.byteLength(rendu.svg, 'utf8'),
        primitives: rendu.boites,
        polygones: rendu.polygones,
        niveaux: rendu.niveaux,
        categories: rendu.categories,
        pont: etatPont && { base: etatPont.base, outil: etatPont.outil, lignes: etatPont.lignes, sansPosition: etatPont.sansPosition },
      };
    },
  },
];

const parNom = new Map(OUTILS.map((outil) => [outil.name, outil]));

// ---------------------------------------------------------------- resources

const RESSOURCES = [
  {
    uri: 'coffre://CONTEXTE.md',
    name: 'CONTEXTE',
    title: 'Contexte du projet ATLAS / STARNET',
    description: 'À lire en premier : le contexte et l’état des six volumes, avec le renvoi vers chaque note.',
    mimeType: 'text/markdown',
    lire: () => lireDocument(RACINE, DOCUMENTS.contexte),
  },
  {
    uri: 'coffre://INDEX.md',
    name: 'INDEX',
    title: 'Index global du coffre',
    description: 'Le plan des six volumes et les neuf thèmes transverses.',
    mimeType: 'text/markdown',
    lire: () => lireDocument(RACINE, DOCUMENTS.index),
  },
  {
    uri: 'coffre://TACHES-GLOBALES.md',
    name: 'TACHES-GLOBALES',
    title: 'Les 52 actions consolidées',
    description: 'Les 503 tâches d’origine fusionnées en 52 actions, en dix thèmes.',
    mimeType: 'text/markdown',
    lire: () => lireDocument(RACINE, DOCUMENTS.taches),
  },
  {
    uri: 'coffre://apprentissages/00-index.md',
    name: 'APPRENTISSAGES',
    title: 'Index des apprentissages',
    description: 'Les entrées écrites par coffre_apprendre, par type, avec leur date et leur session.',
    mimeType: 'text/markdown',
    lire: () => lireDocument(RACINE, 'apprentissages/00-index.md'),
  },
  {
    uri: 'atlas://modele-personnel',
    name: 'MODELE-PERSONNEL',
    title: 'Fiche du modèle personnel ATLAS',
    description: 'Version, architecture, classes, métriques avant/après, chemins et limites du modèle personnel de politique d’appels d’outils.',
    mimeType: 'application/json',
    lire: () => lireFicheModelePersonnel(RACINE),
  },
];

async function lireRessource(uri) {
  if (typeof uri !== 'string') return null;
  const fixe = RESSOURCES.find((ressource) => ressource.uri === uri);
  if (fixe) {
    const lu = fixe.lire();
    return lu.etat === 'ok' ? { uri, mimeType: fixe.mimeType, text: lu.texte } : null;
  }
  const prefixe = 'coffre://notes/';
  if (!uri.startsWith(prefixe)) return null;
  const lu = lireNote(RACINE, { note: decodeURIComponent(uri.slice(prefixe.length)) });
  return lu.etat === 'ok' ? { uri, mimeType: 'text/markdown', text: lu.texte } : null;
}

// ---------------------------------------------------------------- JSON-RPC

function erreur(id, code, message, data) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

function resultat(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function schemaValide(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'les arguments doivent être un objet';
  const proprietes = schema.properties ?? {};
  for (const cle of schema.required ?? []) {
    if (!(cle in args)) return `argument requis manquant : ${cle}`;
  }
  for (const [cle, valeur] of Object.entries(args)) {
    if (!(cle in proprietes)) return `argument inconnu : ${cle} (attendus : ${Object.keys(proprietes).join(', ') || 'aucun'})`;
    const attendu = proprietes[cle];
    if (valeur === undefined) continue;
    if (attendu.type === 'string' && typeof valeur !== 'string') return `${cle} doit être une chaîne`;
    if (attendu.type === 'integer' && !Number.isInteger(valeur)) return `${cle} doit être un entier`;
    if (attendu.type === 'boolean' && typeof valeur !== 'boolean') return `${cle} doit être un booléen`;
    if (attendu.enum && !attendu.enum.includes(valeur)) return `${cle} doit valoir ${attendu.enum.join(' | ')}`;
    if (typeof attendu.minimum === 'number' && valeur < attendu.minimum) return `${cle} doit être ≥ ${attendu.minimum}`;
    if (typeof attendu.maximum === 'number' && valeur > attendu.maximum) return `${cle} doit être ≤ ${attendu.maximum}`;
  }
  return null;
}

async function traiter(message) {
  const { id, method, params } = message ?? {};
  if (typeof method !== 'string') return erreur(id, -32600, 'requête invalide : method manquant');

  switch (method) {
    case 'initialize':
      return resultat(id, {
        protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : PROTOCOLE,
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false } },
        serverInfo: { name: NOM, version: VERSION },
        instructions:
          'Règle de session, pour toute session de ce dépôt : (1) lis d’abord la ressource coffre://CONTEXTE.md, ou l’outil coffre_contexte, puis coffre://INDEX.md ; (2) cherche dans le coffre par le MCP — coffre_chercher, coffre_lire_note, coffre_taches_globales — avant d’ouvrir un fichier à la main ; (3) écris dans le coffre, avec coffre_apprendre, toute décision, bonne pratique, piège ou fait vérifié, avec sa source (note et page, commit, commande) et sa session ; relis-les avec coffre_apprentissages ; (4) n’écris jamais dans obsidian/volumes/ à la main : ces notes sont en lecture seule. Le serveur sert aussi la bibliothèque front de Sextant (composants/objets) et un rendu 3D hors navigateur de la géométrie publiée par un pont Revit ; aucune coordonnée n’est inventée.',
      });
    case 'ping':
      return resultat(id, {});
    case 'resources/list':
      return resultat(id, {
        resources: RESSOURCES.map(({ uri, name, title, description, mimeType }) => ({ uri, name, title, description, mimeType })),
      });
    case 'resources/read': {
      const uri = params?.uri;
      const lu = await lireRessource(uri);
      if (!lu) return erreur(id, -32602, `ressource inconnue : ${String(uri)}`, { ressources: [...RESSOURCES.map((ressource) => ressource.uri), 'coffre://notes/<chemin>'] });
      return resultat(id, { contents: [lu] });
    }
    case 'tools/list':
      return resultat(id, {
        tools: OUTILS.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema })),
      });
    case 'tools/call': {
      const nom = params?.name;
      const outil = parNom.get(nom);
      if (!outil) return erreur(id, -32602, `outil inconnu : ${String(nom)}`, { outils: [...parNom.keys()] });
      const argumentsRecus = params?.arguments ?? {};
      const invalide = schemaValide(outil.inputSchema, argumentsRecus);
      if (invalide) return erreur(id, -32602, invalide);
      try {
        const donnees = await outil.run(argumentsRecus);
        const echec = donnees?.etat && donnees.etat !== 'ok';
        return resultat(id, {
          content: [{ type: 'text', text: JSON.stringify(donnees, null, 2) }],
          structuredContent: donnees,
          isError: Boolean(echec),
        });
      } catch (cause) {
        log(`tools/call ${nom} a échoué : ${String(cause?.message ?? cause)}`);
        return resultat(id, {
          content: [{ type: 'text', text: `Échec de ${nom} : ${String(cause?.message ?? cause)}` }],
          isError: true,
        });
      }
    }
    default:
      return erreur(id, -32601, `méthode inconnue : ${method}`);
  }
}

function envoyer(reponse) {
  process.stdout.write(`${JSON.stringify(reponse)}\n`);
}

async function boucle() {
  const lignes = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const ligne of lignes) {
    const brut = ligne.trim();
    if (!brut) continue;
    let message;
    try {
      message = JSON.parse(brut);
    } catch {
      envoyer(erreur(null, -32700, 'JSON invalide'));
      continue;
    }
    if (Array.isArray(message)) {
      const reponses = [];
      for (const element of message) reponses.push(await traiter(element));
      envoyer(reponses);
      continue;
    }
    if (message?.id === undefined) {
      // Notification: no response, whatever happens.
      if (typeof message?.method === 'string' && !message.method.startsWith('notifications/')) {
        log(`notification inattendue : ${message.method}`);
      }
      continue;
    }
    try {
      envoyer(await traiter(message));
    } catch (cause) {
      envoyer(erreur(message.id, -32603, 'erreur interne', String(cause?.message ?? cause)));
    }
  }
}

// ---------------------------------------------------------------- exports
//
// The same tools answer twice: on stdio when this file is the entry point, and
// over HTTP Streamable when `services/pipeline` imports it (route `/mcp`).
// Importing must therefore start nothing: no banner, no stdin loop.

export const SERVER_INFO = Object.freeze({ name: NOM, version: VERSION });
export const ROOT = RACINE;

export function listTools() {
  return OUTILS.map(({ name, title, description, inputSchema }) => ({
    name,
    title,
    description,
    inputSchema,
  }));
}

export function listResources() {
  return RESSOURCES.map(({ uri, name, title, description, mimeType }) => ({
    uri,
    name,
    title,
    description,
    mimeType,
  }));
}

/** One JSON-RPC message in, one response out. `null` for a notification. */
export const handle = traiter;

const EST_PRINCIPAL =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (EST_PRINCIPAL) {
  process.stderr.write(`${NOM} MCP ready — racine ${RACINE} — pont ${BASE}\n`);
  boucle().catch((cause) => {
    log(`boucle interrompue : ${String(cause?.message ?? cause)}`);
    process.exitCode = 1;
  });
}
