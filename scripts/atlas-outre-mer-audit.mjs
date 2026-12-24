// Audit Outre-mer — étape 74. Aucun chiffre inventé : chaque trou dit si la source existe pour le
// territoire, si elle est branchée dans les agrégats ATLAS, qui la publie et sous quelle forme.
export const OUTRE_MER_AUDIT = Object.freeze({
  ecritLe: '2026-12-24',
  territoires: {
    '971': {
      nom: 'Guadeloupe',
      population: { statut: 'branché', source: 'INSEE — DS_POPULATIONS_HISTORIQUES (PMUN, API Melodi), 2017-2024', fichier: 'series-971.json', forme: 'série communale' },
      iris: { statut: 'branché', source: 'INSEE — RP 2022 à l’IRIS (hors Mayotte)', forme: 'profil IRIS agrégé par commune', note: 'présent dans les fichiers iris-27 et iris-28 (971-974)' },
      dvf: { statut: 'branché', source: 'DGFiP — Demandes de valeurs foncières, fichiers 2024 et 2025', fichier: 'public/data/layers/france-dvf/971-*.part-01.json', forme: 'ventes géolocalisées Maison/Appartement' },
      revenu: { statut: 'non publié par FiLoSoFi fiscal', source: 'INSEE — FiLoSoFi 2021', forme: 'couverte par l’Enquête Budget de Famille 2017 (extension DOM) pour 2021, pas de base communale FiLoSoFi diffusée', note: 'aucun revenu affiché pour 971' },
      rpps: { statut: 'branché', source: 'Annuaire Santé RPPS', forme: 'généralistes par commune' },
      zonageArs: { statut: 'branché', source: 'DataSanté / Atlasanté (data.gouv.fr), arrêtés ARS', forme: 'niveau zmed_niveau + date zmed_date_arrete' },
      finess: { statut: 'branché', source: 'FINESS / data.gouv.fr (open-finess enrichi)', forme: 'points géolocalisés par catégorie' },
    },
    '972': {
      nom: 'Martinique',
      population: { statut: 'branché', source: 'INSEE — DS_POPULATIONS_HISTORIQUES (PMUN, API Melodi), 2017-2024', fichier: 'series-972.json', forme: 'série communale' },
      iris: { statut: 'branché', source: 'INSEE — RP 2022 à l’IRIS (hors Mayotte)', forme: 'profil IRIS agrégé par commune', note: 'présent dans les fichiers iris-27 et iris-28 (971-974)' },
      dvf: { statut: 'branché', source: 'DGFiP — Demandes de valeurs foncières, fichiers 2024 et 2025', fichier: 'public/data/layers/france-dvf/972-*.part-01.json', forme: 'ventes géolocalisées Maison/Appartement' },
      revenu: { statut: 'source existe, non branchée dans cet agrégat', source: 'INSEE — FiLoSoFi 2021 (diffusé France métropolitaine, Martinique, La Réunion)', forme: 'base communale niveau de vie médian', note: 'series-972.json contient population seulement ; aucun revenu inventé' },
      rpps: { statut: 'branché', source: 'Annuaire Santé RPPS', forme: 'généralistes par commune' },
      zonageArs: { statut: 'branché', source: 'DataSanté / Atlasanté (data.gouv.fr), arrêtés ARS', forme: 'niveau zmed_niveau + date zmed_date_arrete' },
      finess: { statut: 'branché', source: 'FINESS / data.gouv.fr (open-finess enrichi)', forme: 'points géolocalisés par catégorie' },
    },
    '973': {
      nom: 'Guyane',
      population: { statut: 'branché', source: 'INSEE — DS_POPULATIONS_HISTORIQUES (PMUN, API Melodi), 2017-2024', fichier: 'series-973.json', forme: 'série communale' },
      iris: { statut: 'branché', source: 'INSEE — RP 2022 à l’IRIS (hors Mayotte)', forme: 'profil IRIS agrégé par commune', note: 'présent dans les fichiers iris-27 et iris-28 (971-974)' },
      dvf: { statut: 'branché', source: 'DGFiP — Demandes de valeurs foncières, fichiers 2024 et 2025', fichier: 'public/data/layers/france-dvf/973-*.part-01.json', forme: 'ventes géolocalisées Maison/Appartement' },
      revenu: { statut: 'non publié par FiLoSoFi fiscal', source: 'INSEE — FiLoSoFi 2021', forme: 'couverte par l’Enquête Budget de Famille 2017 (extension DOM) pour 2021, pas de base communale FiLoSoFi diffusée', note: 'aucun revenu affiché pour 973' },
      rpps: { statut: 'branché', source: 'Annuaire Santé RPPS', forme: 'généralistes par commune' },
      zonageArs: { statut: 'branché', source: 'DataSanté / Atlasanté (data.gouv.fr), arrêtés ARS', forme: 'niveau zmed_niveau + date zmed_date_arrete' },
      finess: { statut: 'branché', source: 'FINESS / data.gouv.fr (open-finess enrichi)', forme: 'points géolocalisés par catégorie' },
    },
    '974': {
      nom: 'La Réunion',
      population: { statut: 'branché', source: 'INSEE — DS_POPULATIONS_HISTORIQUES (PMUN, API Melodi), 2017-2024', fichier: 'series-974.json', forme: 'série communale' },
      iris: { statut: 'branché', source: 'INSEE — RP 2022 à l’IRIS (hors Mayotte)', forme: 'profil IRIS agrégé par commune', note: 'présent dans les fichiers iris-27 et iris-28 (971-974)' },
      dvf: { statut: 'branché', source: 'DGFiP — Demandes de valeurs foncières, fichiers 2024 et 2025', fichier: 'public/data/layers/france-dvf/974-*.part-01.json', forme: 'ventes géolocalisées Maison/Appartement' },
      revenu: { statut: 'source existe, non branchée dans cet agrégat', source: 'INSEE — FiLoSoFi 2021 (diffusé France métropolitaine, Martinique, La Réunion)', forme: 'base communale niveau de vie médian', note: 'series-974.json contient population seulement ; aucun revenu inventé' },
      rpps: { statut: 'branché', source: 'Annuaire Santé RPPS', forme: 'généralistes par commune' },
      zonageArs: { statut: 'branché', source: 'DataSanté / Atlasanté (data.gouv.fr), arrêtés ARS', forme: 'niveau zmed_niveau + date zmed_date_arrete' },
      finess: { statut: 'branché', source: 'FINESS / data.gouv.fr (open-finess enrichi)', forme: 'points géolocalisés par catégorie' },
    },
    '976': {
      nom: 'Mayotte',
      population: { statut: 'série historique non branchée', source: 'INSEE — recensement de la population à Mayotte (dernier recensement général 2017 ; premier millésime 2023 diffusé en juin 2026)', forme: 'API Melodi DS_POPULATIONS_HISTORIQUES ne renvoie aucune observation pour 976 (vérifié le 2026-12-24) ; la population légale du moment vient de geo.api.gouv.fr', note: 'series-976.json est vide : aucune série inventée' },
      iris: { statut: 'non publié', source: 'INSEE — RP à l’IRIS', forme: 'données RP à l’IRIS diffusées sur « l’ensemble de la France hors Mayotte » ; les contours IRIS existent pour Mayotte (IGN/INSEE) mais pas les données RP IRIS', note: 'aucun profil IRIS à Mayotte' },
      dvf: { statut: 'non publié', source: 'DGFiP — Demandes de valeurs foncières', forme: 'la DGFiP ne dispose pas des mutations de Mayotte : DVF couvre le territoire métropolitain et les DOM-TOM sauf Alsace, Moselle et Mayotte', note: 'aucun prix DVF à Mayotte ; aucune estimations inventées' },
      revenu: { statut: 'non publié par FiLoSoFi', source: 'INSEE — FiLoSoFi / Filosofi 2', forme: 'aucune statistique de revenus diffusée pour Mayotte (qualité d’appariement des fichiers fiscaux insuffisante) ; 2021 couverte par l’Enquête Budget de Famille 2017 (extension DOM)', note: 'aucun revenu affiché pour Mayotte' },
      rpps: { statut: 'branché', source: 'Annuaire Santé RPPS', forme: 'généralistes par commune (13 communes rattachées)' },
      zonageArs: { statut: 'branché', source: 'DataSanté / Atlasanté (data.gouv.fr), arrêtés ARS', forme: 'niveau zmed_niveau + date zmed_date_arrete (17 communes)' },
      finess: { statut: 'branché', source: 'FINESS / data.gouv.fr (open-finess enrichi)', forme: 'points géolocalisés par catégorie (151 points)' },
    },
  },
});

export function auditOutreMer(dept) {
  const code = String(dept || '').toUpperCase();
  const t = OUTRE_MER_AUDIT.territoires[code];
  if (!t) return null;
  const lignes = Object.entries(t).filter(([k]) => k !== 'nom').map(([k, v]) => `${k} : ${v.statut} — publié par ${v.source} ; forme : ${v.forme}${v.note ? ` ; ${v.note}` : ''}`);
  return { code, nom: t.nom, lignes, brut: t };
}
