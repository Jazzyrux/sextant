#!/usr/bin/env node
/**
 * `sextant-3d` — an MCP server for the agent, not for the product.
 *
 * JSON-RPC 2.0, one message per line, diagnostics on stderr only. It exposes
 * the front-end library of `src/shell/` and a headless 3D render of a
 * Revit bridge's published geometry. Zero dependencies: it runs on the Node
 * that already runs the checkout.
 *
 *   node mcp/sextant-3d/server.mjs [--root <checkout>] [--base <bridge url>]
 *
 * The client that should use it is configured in `.mcp.json` at the root.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

import { lireEntree, listerBibliotheque } from './bibliotheque.mjs';
import { extruderEmpreintes, quartierDeTest } from './empreintes.mjs';
import { PRIMITIVES_TEST } from './primitives.mjs';
import { rendreIsometrique } from './projection.mjs';
import { BASE_DEFAUT, PROTOCOLE, lireGeometrie } from './revit.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const valeurDe = (drapeau, defaut) => {
  const index = args.indexOf(drapeau);
  return index >= 0 && args[index + 1] ? args[index + 1] : defaut;
};
const RACINE = path.resolve(valeurDe('--root', path.resolve(ICI, '..', '..')));
const BASE = valeurDe('--base', process.env.SEXTANT_REVIT_MCP_URL || BASE_DEFAUT);
const NOM = 'sextant-3d';
const VERSION = '1.0.0';

const log = (ligne) => process.stderr.write(`[${NOM}] ${ligne}\n`);

// ---------------------------------------------------------------- tools

const OUTILS = [
  {
    name: 'bibliotheque_lister',
    title: 'Lister la bibliothèque front',
    description:
      'Scanne src/shell/ui/, src/shell/sheets/ et les modules src/shell/*.js sur le disque et rend chaque composant (.vue) et chaque objet (.js) : nom, catégorie, fichier, lignes, octets. Ne charge rien, ne suppose rien : une racine absente est listée dans racinesAbsentes, et un dépôt sans bibliothèque est rendu { etat: "absente" }.',
    inputSchema: {
      type: 'object',
      properties: {
        limite: {
          type: 'integer',
          minimum: 1,
          maximum: 1000,
          description:
            'Entrées rendues par liste (composants, objets). Absent : tout le catalogue, avec `total` exact.',
        },
      },
      additionalProperties: false,
    },
    run: ({ limite }) => listerBibliotheque(RACINE, { limite }),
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
  {
    name: 'empreintes_rendre_3d',
    title: 'Extruder des empreintes en volumes 3D (sans Revit)',
    description:
      'Fabrique des volumes à partir d’empreintes publiées (GeoJSON Overpass, cadastre) et les rend en SVG isométrique : hauteur lue dans height/building:height, sinon building:levels × hauteurNiveauM, sinon l’empreinte est comptée sansHauteur et aucun volume n’est fabriqué. Une empreinte nue ne devient jamais un bâtiment. Le résumé publie les comptes, la surface au sol, les sommets et les faces du maillage ; le rendu sans entrée utilise le quartier de test, étiqueté fixture.',
    inputSchema: {
      type: 'object',
      properties: {
        entree: {
          type: 'string',
          description:
            'Chemin, relatif au dépôt, d’un GeoJSON d’empreintes (FeatureCollection, Feature, Polygon ou MultiPolygon). Absent : quartier de test. ',
        },
        sortie: {
          type: 'string',
          description: 'Chemin du SVG écrit, relatif à la racine du dépôt.',
        },
        hauteurNiveauM: {
          type: 'integer',
          minimum: 2,
          maximum: 10,
          description: 'Hauteur d’un niveau quand seuls les niveaux sont publiés (mètres).',
        },
        hauteurDefautM: {
          type: 'integer',
          minimum: 0,
          maximum: 400,
          description:
            'Hauteur appliquée aux empreintes sans hauteur ni niveaux. 0 (défaut) : aucune, elles restent exclues.',
        },
        niveauDetail: {
          type: 'integer',
          enum: [1, 2],
          description: '1 : volume seul. 2 : un plancher par niveau publié.',
        },
        largeur: { type: 'integer', minimum: 320, maximum: 4096 },
        hauteur: { type: 'integer', minimum: 240, maximum: 4096 },
        titre: { type: 'string', description: 'Titre du rendu.' },
      },
      additionalProperties: false,
    },
    run: ({
      entree,
      sortie = 'artifacts/empreintes-3d.svg',
      hauteurNiveauM,
      hauteurDefautM,
      niveauDetail,
      largeur,
      hauteur,
      titre,
    }) => {
      let collection;
      let sources;
      if (entree) {
        const source = path.resolve(RACINE, entree);
        if (source !== RACINE && !source.startsWith(RACINE + path.sep))
          return { etat: 'refus', erreur: `entrée hors du dépôt : ${entree}` };
        if (!existsSync(source))
          return { etat: 'absente', erreur: `entrée introuvable : ${entree}` };
        collection = JSON.parse(readFileSync(source, 'utf8'));
        sources = [`fichier:${entree}`];
      } else {
        collection = quartierDeTest();
        sources = ['fixture'];
      }
      const resultat = extruderEmpreintes(collection, {
        hauteurNiveau: hauteurNiveauM,
        hauteurDefaut: hauteurDefautM && hauteurDefautM > 0 ? hauteurDefautM : null,
        niveauDetail,
      });
      if (resultat.etat !== 'ok')
        return { etat: resultat.etat, sources, comptes: resultat.comptes, rendu: null };
      const rendu = rendreIsometrique(resultat.primitives, {
        largeur,
        hauteur,
        titre,
        sources,
        note: entree
          ? 'Volumes extrudés depuis des empreintes publiées ; hauteur jamais inventée.'
          : 'Quartier de test synthétique — pas une ville réelle.',
      });
      const cible = path.resolve(RACINE, sortie);
      if (cible !== RACINE && !cible.startsWith(RACINE + path.sep))
        return { etat: 'refus', erreur: `sortie hors du dépôt : ${sortie}`, rendu: null };
      mkdirSync(path.dirname(cible), { recursive: true });
      writeFileSync(cible, rendu.svg, 'utf8');
      return {
        etat: 'ok',
        sources,
        sortie: path.relative(RACINE, cible).split(path.sep).join('/'),
        octets: Buffer.byteLength(rendu.svg, 'utf8'),
        primitives: rendu.boites,
        polygones: rendu.polygones,
        categories: rendu.categories,
        niveaux: rendu.niveaux,
        mesh: { sommets: resultat.maillage.vertices.length, faces: resultat.maillage.faces.length },
        comptes: resultat.comptes,
        aireTotale: Math.round(resultat.aireTotale),
        hauteurMax: resultat.hauteurMax,
      };
    },
  },
];

const parNom = new Map(OUTILS.map((outil) => [outil.name, outil]));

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
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: NOM, version: VERSION },
        instructions:
          'Bibliothèque front de Sextant (composants de src/shell/ui et modules du shell), rendu 3D hors navigateur de la géométrie publiée par un pont Revit, et extrusion d’empreintes publiées (OSM/Overpass) en volumes sans Revit. Aucune coordonnée ni hauteur n’est inventée : un pont sans géométrie le dit, une empreinte sans hauteur reste exclue.',
      });
    case 'ping':
      return resultat(id, {});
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

process.stderr.write(`${NOM} MCP ready — racine ${RACINE} — pont ${BASE}\n`);
boucle().catch((cause) => {
  log(`boucle interrompue : ${String(cause?.message ?? cause)}`);
  process.exitCode = 1;
});
