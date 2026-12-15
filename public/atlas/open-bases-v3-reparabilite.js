/* ATLAS — troisième vague, famille 2 : Indice de réparabilité.
 *
 * data.gouv.fr, 421 fiches « Indice de réparabilité » (495 ressources CSV/XLSX,
 * 9,791,927 octets). Toutes les ressources sont lues en entier, sans plafond ;
 * les doublons d'une même version (id_unique + nom_modele) sont fusionnés en
 * gardant la date de calcul la plus récente. Aucune de ces fiches ne publie de
 * coordonnée : chaque modèle est placé au siège de l'organisation data.gouv qui
 * publie la fiche (SIRET -> API Recherche d'entreprises) ou du metteur, avec
 * une table embarquée et un repli live. Chaque point est un point dérivé
 * déclaré dans la fiche.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v3 = window.ATLAS_OPEN_BASES_V3;
  if (!v2 || !v3) return;
  const { collectIndices, decodeConfig } = v3.helpers;

  const SOURCE = "data.gouv.fr — 421 fiches « Indice de réparabilité » (ministère de la Transition écologique / ADEME, metteurs sur le marché)";
  const SOURCE_URL = "https://www.data.gouv.fr/fr/datasets/?q=indice%20de%20r%C3%A9parabilit%C3%A9";

  async function readIndex() {
    const { RESOURCES, SITES } = await decodeConfig(window.ATLAS_OPEN_BASES_V3_CHUNKS.rep);
    return collectIndices({
      resources: RESOURCES,
      sites: SITES,
      noteField: "note_ir",
      sourceLabel: "indice de r\u00e9parabilit\u00e9",
    });
  }

  v2.register({
    id: "ouv-fr-reparabilite",
    label: "Indice de réparabilité · modèles notés (421 fiches)",
    unit: "mod\u00e8les not\u00e9s",
    source: SOURCE,
    license: 'Licence Ouverte / Etalab — data.gouv.fr',
    count: 5348,
    bytes: 9791927,
    readAt: '2026-12-15T15:30:00Z',
    sourceUrl: SOURCE_URL,
    method: "aucune coordonnée publiée dans les fiches ; toutes les lignes des ressources sont lues sans plafond, la dernière version de chaque (id_unique, nom_modele) est gardée (doublons de versions antérieures fusionnés et déclarés), et chaque modèle est placé au siège de l'organisation publiante par géocodage (SIRET data.gouv / API Recherche d'entreprises ; BAN-OSM pour 7 sièges sans coordonnée ou étrangers) — points dérivés déclarés",
    color: "rgba(134,239,172,.85)",
    read: readIndex,
  });
})();
