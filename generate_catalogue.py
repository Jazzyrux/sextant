#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate CATALOGUE-LIVE-SOURCES.md from catalogue_live_sources.json."""
import json
from collections import OrderedDict

d = json.load(open("catalogue_live_sources.json"))
S = d["sources"]

OVERRIDE = {
    "firms": "clé (400)", "fred": "clé (400)", "ted": "POST (400)",
    "entur": "POST (405)", "landregistry": "POST (415)", "bis": "en ligne (406)",
    "gdelt": "quota (429)", "energidk": "quota (429)", "binance": "zone (451)",
    "overpass": "502", "nrel": "réseau", "usaspending": "réseau",
    "sirene": "clé (401)", "opencorporates": "clé (401)", "ocm": "clé (403)",
    "tomtom": "clé (401)", "here": "clé (401)", "navitia": "clé (401)",
    "gfw": "clé (401)", "faa-nas": "filtré (403)", "entsoe": "clé (403)",
    "electricitymaps": "clé (401)", "eia": "clé (403)", "adzuna": "clé (401)",
    "usajobs": "clé (401)", "francetravail": "clé (401)", "ticketmaster": "clé (401)",
    "iati": "clé (401)", "oecd": "filtré (403)",
}

def badge(s):
    st = s["probe"].get("status")
    if st and 200 <= st < 300:
        return "200"
    if s["id"] in OVERRIDE:
        return OVERRIDE[s["id"]]
    if st and 200 <= st < 300:
        return "200"
    if st in (401, 403):
        return "clé"
    return "?"

def esc(t):
    return t.replace("|", "\\|")

families = OrderedDict()
for s in S:
    families.setdefault(s["family"], []).append(s)

total = len(S)
ok = sum(1 for s in S if badge(s) == "200")
key = sum(1 for s in S if badge(s).startswith("clé"))
other = total - ok - key

out = []
out.append("# Cent sources live plotables — catalogue pour un projet type Sextant\n")
out.append(
    "**Objet.** Une centaine de flux publics, cartographiables ou traçables, classés selon les **16 familles de couches** "
    "du dossier ATLAS/STARNET (vol. 02) et alignés sur la logique de Sextant : un point, une ligne, un polygone ou une série, "
    "un rythme, une règle vérifiable.\n")
out.append(
    f"**Méthode.** {total} endpoints ont été appelés une fois le **2 décembre 2026** depuis un réseau cloud. "
    f"**{ok}** ont répondu en 2xx ; **{key}** sont en ligne mais exigent une clé ou un appel authentifié ; **{other}** n'ont pas "
    "répondu en succès pour une autre raison (502, quota, restriction géographique, appel incomplet). Une réponse HTTP prouve que l'endpoint existe, "
    "**pas** que la donnée est fraîche, complète, ni que ses droits autorisent l'usage prévu.\n")
out.append(
    "**Complément — couches live branchées dans le dépôt.** Le même travail a été poussé dans `sextant/` : "
    "**1 135 couches live** confirmées par une collecte réelle le 2 décembre 2026 (424 flux GTFS-RT, 672 systèmes GBFS "
    "sans compte, 39 autres flux), 1 174 entrées de registre et 1 235 couches au catalogue. Détail des lots, des refus "
    "et des preuves : [`sextant/docs/LIVE-SOURCES.md`](sextant/docs/LIVE-SOURCES.md) et "
    "[`sextant-live/BRANCHEMENT.md`](sextant-live/BRANCHEMENT.md).\n")
out.append(
    "**Lecture des colonnes.** *Tracé* = ce que l'on peut dessiner ou mettre en série. *Règle logique* = un exemple de condition "
    "directement calculable sur le flux, pas une recommandation métier. *Sonde* = statut HTTP observé ; `clé` signifie que la "
    "source est vivante mais requiert un compte gratuit ou payant.\n")

out.append("## Ce que « plotable en logique » veut dire ici\n")
out.append(
    "Une source n'entre dans le catalogue que si elle produit au moins une **grandeur comparable dans le temps ou dans l'espace** "
    "et un **attribut de décision**. Cinq familles de règles suffisent à couvrir l'usage :\n")
out.append("| Type de règle | Forme | Exemple pris dans le catalogue |")
out.append("|---|---|---|")
out.append("| Seuil | `valeur > x` | vent > 15 m/s → opération suspendue (Open-Meteo) ; PM2,5 > 25 µg/m³ → activité réduite |")
out.append("| Proximité | `distance(objet, zone) < d` | alerte NWS ∩ emprise de chantier ; foyer FIRMS à moins de 10 km d'un actif |")
out.append("| Appartenance | `objet ∈ zone` | parcelle PLUTO en zonage industriel ; navire dans une zone EMODnet restreinte |")
out.append("| Fraîcheur | `now − known_at > Δ` | AIS muet depuis 6 h ; note OSM non résolue depuis 30 j ; dépôt SEC de plus de 7 j |")
out.append("| Cohérence croisée | `source A ≠ source B` | deux réseaux ADS-B en désaccord ; prix Land Registry > 2 × médiane ; écart FMI / Banque mondiale > 2 % |")
out.append("")

out.append("## Les douze ensembles à brancher d'abord\n")
out.append(
    "Ils couvrent le socle recommandé par le dossier — géographie, établissements, nautisme, météo, missions — et se recoupent "
    "entre eux, ce qui permet de tester la logique avant d'ajouter du volume.\n")
out.append("| Ensemble | Sources | Pourquoi en premier |")
out.append("|---|---|---|")
out.append("| Météo et aléas | Open-Meteo (4 API), MET Norway, NWS | Quatre familles de règles pour un seul branchement, sans clé |")
out.append("| Maritime | NOAA CO-OPS, NDBC, EMODnet WFS, UN/LOCODE | Marées, houle, câbles et codes portuaires : le terrain nautique de Sextant |")
out.append("| Aviation | OpenSky, adsb.lol, adsb.fi, METAR | Recoupement de trois réseaux : première vraie règle de cohérence croisée |")
out.append("| Bâti et parcelles | IGN WFS, Overture, NYC PLUTO, Microsoft Buildings | Emprise, usage, hauteur : la base du calcul de faisabilité |")
out.append("| Entreprises | recherche-entreprises, GLEIF, SEC EDGAR | Établissement, entité juridique, dépôt réglementaire : trois granularités |")
out.append("| Observation | Earth Search, Planetary Computer, Copernicus, GIBS | Imagerie récente et datée, avec filtre de nuages |")
out.append("| Énergie | Carbon Intensity, NESO, Energi Data, ERCOT | Séries horaires courtes, idéales pour tester les seuils |")
out.append("| Risques | GDACS, EONET, USGS, EMSC, FEMA | Quatre échelles d'alerte, du global au comté |")
out.append("| Capacités | Open Charge Map, NREL, CityBikes, GBFS, ParkenDD | Disponibilité réelle, pas seulement l'infrastructure |")
out.append("| Projets immobiliers | Permis NYC, Chicago, Austin, Inside Airbnb | Le pipeline amont d'un projet, avant qu'il n'existe |")
out.append("| Emploi | France Travail, ESCO, USAJOBS, Himalayas | Compétence, offre, salaire : la capacité de main-d'œuvre |")
out.append("| Missions | HDX, UNHCR, WHO, IATI | Le vocabulaire des résultats et des engagements |")
out.append("")

for fam, rows in families.items():
    n = len(rows)
    out.append(f"## {fam} — {n} sources\n")
    out.append("| # | Source | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |")
    out.append("|---|---|---|---|---|---|---|---|")
    for i, s in enumerate(rows, 1):
        out.append(
            f"| {i} | [{esc(s['name'])}]({s['url']}) | {esc(s['tracks'])} | {esc(s['cadence'])} | {esc(s['auth'])} | "
            f"{esc(s['logic'])} | {esc(s['license'])} | {badge(s)} |")
    out.append("")

out.append("## Socles de découverte — cinq catalogueurs qui valent mille jeux locaux\n")
out.append("| Socle | Endpoint | Accès | Ce qu'il apporte |")
out.append("|---|---|---|---|")
for s in d["socles"]:
    out.append(f"| **{s['name']}** | [{s['url']}]({s['url']}) | {s['auth']} | {s['note']} |")
out.append("")

out.append("## Ce que ce catalogue ne prouve pas\n")
out.append(
    "- **Les droits ne sont pas qualifiés usage par usage.** Une licence affichée ne couvre ni le cache, ni la redistribution, "
    "ni l'entraînement. Les mentions « à qualifier » du dossier ATLAS restent la règle : chaque source doit être revue pour "
    "consultation, cache, affichage, enrichissement, redistribution et usage commercial.\n"
    "- **La fraîcheur n'est pas mesurée.** Un 200 peut renvoyer un jeu d'il y a trois ans. Les rythmes indiqués sont ceux annoncés "
    "par le producteur, pas ceux observés.\n"
    "- **La qualité géométrique n'est pas vérifiée.** Un GeoJSON peut être vide, décalé ou en projection inattendue.\n"
    "- **Les quotas ne sont pas testés.** Plusieurs sources gratuites plafonnent par IP ou par jour ; la charge réelle de Sextant "
    "les fera basculer en erreur 429.\n"
    "- **Quelques endpoints ont échoué pour des raisons réseau** (Overpass en 502, NREL injoignable depuis ce nuage). "
    "Ils restent au catalogue comme cibles à re-tester depuis un autre réseau, pas comme sources validées.\n")

out.append("## Doublons assumés avec `DATA_SOURCES.md`\n")
out.append(
    "Sextant couvre déjà OpenStreetMap, NASA GIBS, USGS, GDELT, OpenSky, adsb.lol et plusieurs flux GBFS. Ils sont conservés ici "
    "comme **variantes ou points de recoupement** (une seconde source ADS-B, un second géocodeur, une seconde série sismique) ; "
    "ce ne sont pas des ajouts nets au produit. Le reste du catalogue n'apparaît pas dans le registre existant.\n")

out.append("## Passage au registre Sextant\n")
out.append(
    "Le dépôt pousse déjà vers un `PipelineDef` déclaratif plutôt qu'un module par source. Ce catalogue est écrit pour cela : "
    "chaque entrée tient dans une fiche `source_id`, `family`, `endpoint`, `cadence`, `geometry`, `auth`, `license`, `logic_rule`. "
    "Trois étapes suffisent pour l'injecter :\n\n"
    "1. **Choisir 12 entrées** parmi les ensembles ci-dessus et les déclarer comme `SourceCard` avec leur licence et leur attribution.\n"
    "2. **Écrire une règle par source** dans le format `logic_rule` (seuil, proximité, appartenance, fraîcheur, cohérence), "
    "puis la tester sur une emprise réelle.\n"
    "3. **Mesurer le taux de réponse sur 7 jours** avant d'étendre : une source qui dépasse 5 % d'échecs ou 1 % de géométries "
    "invalides sort du socle.\n")

out.append("---\n")
out.append(
    f"*Catalogue généré le 1er décembre 2026. {total} sources, 16 familles, 5 socles de découverte. "
    "Sonde HTTP unique par endpoint, sans authentification. Les données restent la propriété de leurs producteurs ; "
    "les licences indiquées sont celles publiées à cette date.*\n")

open("CATALOGUE-LIVE-SOURCES.md", "w").write("\n".join(out))
print("written", len(out), "lines;", total, "sources;", ok, "ok;", key, "key;", other, "other")
