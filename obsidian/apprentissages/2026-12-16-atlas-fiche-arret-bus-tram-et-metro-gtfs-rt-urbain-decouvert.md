---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — fiche arrêt bus, tram et métro : GTFS-RT urbain découvert dynamiquement"
type: fait_verifie
notes: "[[INDEX]], [[CONTEXTE]]"
source: "public/atlas/place-sheet.js ; scripts/place-nbval.mjs ; recette SETRAM 2026-12-16"
statut: apprentissage
---

# ATLAS — fiche arrêt bus, tram et métro : GTFS-RT urbain découvert dynamiquement

Fournisseur transit ajouté à public/atlas/place-sheet.js : preuve d'arrêt par mode (bus/tram/métro) ou termes arrêt/quai + code stop_id/code_arret, codes d'arrêt lus dans les attributs (stop_id, code_arret, quai, platform…), découverte dynamique des ressources GTFS-RT dans transport.data.gouv.fr/api/datasets (820 jeux examinés, 442 ressources GTFS-RT, 23 candidats pour un arrêt SETRAM), essai des 5 premiers jeux candidats et correspondance d'arrêt par identifiant exact ou segment (stop_point:SP_5126, ST_JJ, 1057) via matchTransitFeed. Rendu : passages (ligne cliquable, heure, retard/avance/annulé, course, direction, rang), perturbations filtrées par arrêt/ligne/période, véhicules proches dans 5 km cliquables. Recette SETRAM Le Mans arrêt 1057 : 37-40 passages, lignes T1 et T2, 1 flux TripUpdate (105 courses, 2502 arrêts) + 30 véhicules dans 5 km, clic ligne T1 ouvre la fiche Ligne T1 ; identité sans entité Wikidata erronée (Mode tram, Code arrêt stop_id=1057). nbval gtfsrt-transit-arrets : 100/100 (population 20332 arrêts, découverte Tisséo sans URL écrite en dur).
