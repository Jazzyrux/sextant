---
date: 2026-12-13
session: "chat code cadastre-release"
sujet: "Géométrie cadastrale publiée en assets de Release GitHub"
type: fait_verifie
notes: "[[volumes/vol-02/01-mandat-et-decisions]]"
source: "commit f841b148 ; curl -sL Release 01.part-01.json -> HTTP 200, 20 970 988 o, sha256 3074d682…a0121"
statut: apprentissage
---

# Géométrie cadastrale publiée en assets de Release GitHub

Les 130 morceaux cadastraux des 17 premiers départements sont sortis du dépôt : chaque morceau est un asset de Release (tags cadastre-2026-12-lot-00, -01, -2b), et index.json porte son URL HTTPS avec le sha256. Le workflow cadastre-release.yml publie avec GITHUB_TOKEN ; un fichier de Release vérifié fait 20 970 988 octets et son sha256 est identique à l’index.
