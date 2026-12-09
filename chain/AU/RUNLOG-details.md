# Maillon 1 AU — échecs et causes

Complément de `chain/AU/RUNLOG.md`. Preuves : `chain/AU/RUNLOG-probes.md`.

- ASIC Connect [AU-S03] : **403**, page Cloudflare « Attention Required! », même avec un UA
  navigateur, sans cookie ni JS. Protection anti-bot, pas un refus d'accès écrit. Non contourné.
- Published notices [AU-S13] : **202** sans corps, challenge anti-bot.
- `api.asic.gov.au` [AU-S26] et `www.gazette.gov.au` [AU-S30] : `curl: (6) Could not resolve
  host`. Preuves d'absence de canal, pas des sources mortes constatées dans le temps.
- ABN Lookup `/Search/Results?name=bhp` et `/Search/ByAbn` : **404** (9 297 o) après refonte du
  site ; aucune recherche par nom validée, seule la fiche par ABN [AU-S15]. Ces URL ne sont pas
  des sources.
- URL ASIC périmées (copyright, gazettes, asic-data, data-and-statistics) : **404** (65 109 o).
  URL valides retrouvées puis testées ; les 404 ne sont pas citées.
