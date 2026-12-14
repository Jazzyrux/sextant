---
date: 2026-12-14
session: "chat code cadastre-release"
sujet: "Le 975 n’a pas d’archive cadastrale départementale"
type: fait_verifie
notes: "[[volumes/vol-02/01-mandat-et-decisions]]"
source: "curl -sL …/975/cadastre-975-departements.geojson.gz -> http=404, 284 o ; run Actions cadastre-2026-12-lot-11 en échec"
statut: apprentissage
---

# Le 975 n’a pas d’archive cadastrale départementale

Saint-Pierre-et-Miquelon (975) est une collectivité, pas un département : https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/975/cadastre-975-departements.geojson.gz répond HTTP 404. La liste par défaut doit donc compter 101 départements, et le lot 11 échoue si on le lance sur 975.
