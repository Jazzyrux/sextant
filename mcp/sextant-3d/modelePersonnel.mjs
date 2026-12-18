/**
 * Interrogation du modèle personnel ATLAS depuis le MCP maison.
 *
 * Le modèle est un fichier JSON versionné (`public/data/atlas-policy/policy-model.json`),
 * entraîné par `scripts/train-atlas-policy.mjs` à partir des catalogues réels.
 * Ce module ne code aucune réponse : il lit le modèle et rend une proposition
 * (outil, couche, paramètres, confiance) ou un repli propre si le modèle est
 * indisponible ou peu sûr. Il ne bloque jamais l'appelant.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import {
  aiFicheModelePolitique,
  aiModelePolitiqueValide,
  aiPolitiqueDemander,
} from '../../scripts/atlas-ai-outils.mjs';

export const MODELE_RELATIF = 'public/data/atlas-policy/policy-model.json';
export const SEUIL_CONFIANCE_DEFAUT = 0.45;

export function cheminModele(racine, env = process.env) {
  const override = String(env?.ATLAS_POLICY_MODEL || '').trim();
  if (override) return path.isAbsolute(override) ? override : path.resolve(racine, override);
  return path.resolve(racine, MODELE_RELATIF);
}

export function chargerModelePersonnel(racine, env = process.env) {
  const chemin = cheminModele(racine, env);
  if (!existsSync(chemin)) {
    return { disponible: false, chemin, relatif: MODELE_RELATIF, modele: null, erreur: `modèle absent : ${chemin}` };
  }
  try {
    const modele = JSON.parse(readFileSync(chemin, 'utf8'));
    if (!aiModelePolitiqueValide(modele)) {
      return { disponible: false, chemin, relatif: MODELE_RELATIF, modele: null, erreur: 'modèle invalide : têtes manquantes ou mal formées' };
    }
    return { disponible: true, chemin, relatif: MODELE_RELATIF, modele, erreur: null };
  } catch (error) {
    return { disponible: false, chemin, relatif: MODELE_RELATIF, modele: null, erreur: `modèle illisible : ${String(error?.message || error).slice(0, 180)}` };
  }
}

export function interrogerModelePersonnel(racine, { demande, seuilConfiance } = {}, env = process.env) {
  const charge = chargerModelePersonnel(racine, env);
  const texte = String(demande ?? '').trim();
  if (!charge.disponible) {
    return {
      etat: 'ok',
      disponible: false,
      repli: true,
      raison: 'modele_indisponible',
      erreur: charge.erreur,
      modele: { nom: 'atlas-policy', version: null, chemin: charge.relatif },
      proposition: null,
      conseil: 'Poursuivez avec les outils ordinaires : atlas_search_layers, atlas_read_layer, atlas_wfs_zone, atlas_zone_flux ou atlas_simulation.',
    };
  }
  const seuil = Number.isFinite(Number(seuilConfiance)) ? Number(seuilConfiance) : SEUIL_CONFIANCE_DEFAUT;
  const resultat = aiPolitiqueDemander(charge.modele, texte, { seuilConfiance: seuil });
  return {
    etat: 'ok',
    ...resultat,
    modele: { ...(resultat.modele || { nom: 'atlas-policy', version: null }), chemin: charge.relatif, fiche: aiFicheModelePolitique(charge.modele) },
    ...(resultat.repli ? {
      conseil: resultat.disponible
        ? 'Confiance faible : vérifiez la couche et les paramètres avec atlas_search_layers puis atlas_read_layer, ou poursuivez sans bloquer.'
        : 'Poursuivez avec les outils ordinaires : atlas_search_layers, atlas_read_layer, atlas_wfs_zone, atlas_zone_flux ou atlas_simulation.',
    } : {}),
  };
}

export function lireFicheModelePersonnel(racine, env = process.env) {
  const charge = chargerModelePersonnel(racine, env);
  if (!charge.disponible) {
    return { etat: 'indisponible', erreur: charge.erreur, chemin: charge.relatif };
  }
  const fiche = aiFicheModelePolitique(charge.modele);
  if (!fiche) return { etat: 'invalide', erreur: 'fiche impossible : modèle mal formé', chemin: charge.relatif };
  return {
    etat: 'ok',
    texte: JSON.stringify({
      ...fiche,
      usage: 'atlas_modele_personnel {demande, seuil_confiance} propose outil, couche, paramètres et confiance ; repli:true invite à poursuivre avec les outils ordinaires.',
      chemins: {
        modele: MODELE_RELATIF,
        generateur: 'scripts/atlas-modele-dataset.mjs',
        entrainement: 'scripts/train-atlas-policy.mjs',
        rapport: 'public/data/atlas-policy/training-report.json',
        documentation: 'docs/ATLAS-MODELE-PERSONNEL.md',
      },
    }, null, 2),
  };
}
