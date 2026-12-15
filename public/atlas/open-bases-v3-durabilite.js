/* ATLAS — troisième vague, famille 3 : Indice de durabilité téléviseur.
 *
 * data.gouv.fr, 250 fiches « Indice de durabilité téléviseur » (579 ressources CSV/XLSX,
 * 7,782,820 octets). Toutes les ressources sont lues en entier, sans plafond ;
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

  const SOURCE = "data.gouv.fr — 250 fiches « Indice de durabilité - Téléviseur » (ministère de la Transition écologique / ADEME, metteurs sur le marché)";
  const SOURCE_URL = "https://www.data.gouv.fr/fr/datasets/?q=indice%20de%20durabilit%C3%A9%20t%C3%A9l%C3%A9viseur";

  async function readIndex() {
    const { RESOURCES, SITES } = await decodeConfig(window.ATLAS_OPEN_BASES_V3_CHUNKS.dur);
    return collectIndices({
      resources: RESOURCES,
      sites: SITES,
      noteField: "note_id",
      sourceLabel: "indice de durabilit\u00e9 t\u00e9l\u00e9viseur",
    });
  }

  v2.register({
    id: "ouv-fr-durabilite-televiseur",
    label: "Indice de durabilité · téléviseurs (250 fiches)",
    unit: "mod\u00e8les not\u00e9s",
    source: SOURCE,
    license: 'Licence Ouverte / Etalab — data.gouv.fr',
    count: 1547,
    bytes: 7782820,
    readAt: '2026-12-15T15:30:00Z',
    sourceUrl: SOURCE_URL,
    method: "aucune coordonnée publiée dans les fiches ; toutes les lignes des ressources sont lues sans plafond, la dernière version de chaque (id_unique, nom_modele) est gardée (doublons de versions antérieures fusionnés et déclarés), et chaque modèle est placé au siège de l'organisation publiante par géocodage (SIRET data.gouv / API Recherche d'entreprises ; BAN-OSM pour 7 sièges sans coordonnée ou étrangers) — points dérivés déclarés",
    color: "rgba(165,180,252,.85)",
    read: readIndex,
  });
})();
