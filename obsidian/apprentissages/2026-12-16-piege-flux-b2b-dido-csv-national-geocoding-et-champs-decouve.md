---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Piège flux B2B — DiDo CSV national, geocoding et champs découverts"
type: piege
notes: "[[INDEX]], [[CONTEXTE]]"
source: "tests/atlas-etape11-zone-business.test.mjs ; docs/france/FLUX-ZONE-B2B.md"
statut: apprentissage
---

# Piège flux B2B — DiDo CSV national, geocoding et champs découverts

Ne jamais lire les ressources CSV nationales DiDo (275 Mo, Range ignoré, stream >120 s) : utiliser les métadonnées /datafiles/{rid} pour découvrir colonnes/millésime puis /rows filtré par commune (pageSize max 100). Le géocodage rural renvoie souvent le centre de la commune : compter hors bbox et non localisés sans inventer de point. Les plafonds maxGeocode (100), maxPoints matrice (6), maxRadiusKm (50) et maxObjects/maxPages/maxBytes lèvent une ZoneFluxError chiffrée (limit + objets lus/annoncés + pages + octets + latence). Les noms de champs et codes NAF ne sont pas écrits en dur : patterns sémantiques + référentiel/réponses.
