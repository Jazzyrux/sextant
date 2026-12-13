---
date: 2026-12-13
session: "chat code cadastre-release"
sujet: "Les assets de Release GitHub n’ont aucun en-tête CORS"
type: piege
notes: "[[volumes/vol-02/01-mandat-et-decisions]]"
source: "curl -sL -D - -H Origin:… sur 973.part-01.json : aucun en-tête access-control ; relais /api/cadastre/asset -> 200, 20 971 531 o"
statut: apprentissage
---

# Les assets de Release GitHub n’ont aucun en-tête CORS

release-assets.githubusercontent.com ne renvoie pas Access-Control-Allow-Origin : un navigateur ne peut pas lire un asset de Release en direct (fetch échoue). Le serveur du site relaie donc l’asset sous /api/cadastre/asset, même origine, en refusant toute URL hors de github.com/Jazzyrux/sextant/releases/download/, et le lecteur garde la vérification sha256 sur les octets reçus.
