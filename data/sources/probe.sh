#!/usr/bin/env bash
# Sonde HTTP des couches mondiales — cellule SOURCES (ATLAS/Sextant).
# Rejoue chaque URL une fois, sans compte, sans clé, sans CAPTCHA franchi.
# Usage :  bash data/sources/probe.sh [dossier_de_sortie]
# Sortie : <dossier>/probe.tsv
#          colonnes : id, url, http, taille, content_type, temps_s, url_effective, checked_at_utc
#          <dossier>/<id>.body  (corps brut)   <dossier>/<id>.err (stderr curl)
# Relire : column -t -s $'\t' <dossier>/probe.tsv
set -u
OUT="${1:-/tmp/sources-probe}"
mkdir -p "$OUT"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
TSV="$OUT/probe.tsv"
if [ ! -f "$TSV" ]; then
  printf 'id\turl\thttp\tsize\tcontent_type\ttime_total\turl_effective\tchecked_at_utc\n' > "$TSV"
fi

probe() {
  id="$1"; url="$2"
  meta=$(curl -g -sS -m 35 -L -A "$UA" -o "$OUT/$id.body" \
    -w '%{http_code}\t%{size_download}\t%{content_type}\t%{time_total}\t%{url_effective}' \
    "$url" 2> "$OUT/$id.err") || true
  [ -n "$meta" ] || meta=$(printf '000\t0\t\t0\t%s' "$url")
  printf '%s\t%s\t%s\t%s\n' "$id" "$url" "$meta" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$TSV"
  printf '%-22s %s\n' "$id" "$meta"
}

# --- GLEIF / LEI -----------------------------------------------------------
probe gleif-lei-ao    'https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalAddress.country%5D=AO&page%5Bsize%5D=3'
probe gleif-lei-au    'https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalAddress.country%5D=AU&page%5Bsize%5D=3'
probe gleif-name      'https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalName%5D=SONANGOL&page%5Bsize%5D=3'
probe gleif-bhp       'https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalName%5D=BHP&page%5Bsize%5D=3'
probe gleif-ra-ao     'https://api.gleif.org/api/v1/registration-authorities?filter%5Bcountry%5D=AO&page%5Bsize%5D=5'
probe gleif-ra-au     'https://api.gleif.org/api/v1/registration-authorities?filter%5Bcountry%5D=AU&page%5Bsize%5D=5'
probe gleif-ra000005  'https://api.gleif.org/api/v1/registration-authorities/RA000005'
probe gleif-bulk      'https://leidata.gleif.org/api/v1/concatenated-files/lei2/latest'
probe gleif-gc-page   'https://www.gleif.org/en/lei-data/gleif-golden-copy/download-the-golden-copy'
probe gleif-terms     'https://www.gleif.org/en/meta/lei-data-terms-of-use'

# --- OpenCorporates -------------------------------------------------------
probe oc-api-search   'https://api.opencorporates.com/v0.4/companies/search?q=sonangol'
probe oc-api-doc      'https://api.opencorporates.com/documentation/API-Reference'
probe oc-web-ao       'https://opencorporates.com/companies/ao'
probe oc-root         'https://opencorporates.com/'
probe oc-legal        'https://opencorporates.com/legal/terms'

# --- BRIS / portail e-Justice ---------------------------------------------
probe bris-ui         'https://webgate.ec.europa.eu/bris?lang=en'
probe bris-rules      'https://webgate.ec.europa.eu/bris/rules.do?lang=en'
probe bris-js         'https://webgate.ec.europa.eu/bris/main-3QQTTZSC.js'
probe ej-find         'https://e-justice.europa.eu/topics/registers-business-insolvency-land/business-registers-search-company-eu_en'
probe ej-countries    'https://e-justice.europa.eu/topics/registers-business-insolvency-land/business-registers-eu-countries_en'

# --- Banque mondiale ------------------------------------------------------
probe wb-ao           'https://api.worldbank.org/v2/country/AO/indicator/IC.BUS.NDNS.ZS?format=json&per_page=60'
probe wb-au           'https://api.worldbank.org/v2/country/AUS/indicator/IC.BUS.NDNS.ZS?format=json&per_page=60'
probe wb-catalog      'https://datacatalogapi.worldbank.org/ddhxext/DatasetList?format=json&take=2'

# --- Nations unies --------------------------------------------------------
probe un-data         'https://data.un.org/'
probe un-sdg-series   'https://unstats.un.org/SDGAPI/v1/sdg/Series/List?format=json'
probe un-sdg-data     'https://unstats.un.org/SDGAPI/v1/sdg/Series/Data?seriesCode=SI_POV_DAY1&pageSize=1'

# --- Places de marché de données publiques --------------------------------
probe ckan-au         'https://data.gov.au/data/api/3/action/package_search?q=ABN&rows=1'
probe ckan-eu         'https://data.europa.eu/api/hub/search/search?q=company%20register&limit=1'
probe ckan-us-a       'https://catalog.data.gov/api/3/action/package_search?q=business%20register&rows=1'
probe ckan-us-b       'https://catalog.data.gov/api/action/package_search?q=business%20register&rows=1'
probe ckan-us-html    'https://catalog.data.gov/dataset?q=business+register'
probe ckan-pt         'https://dados.gov.pt/api/1/datasets/?q=empresas&page_size=1'
probe ckan-africa     'https://africaopendata.org/api/3/action/package_search?q=company&rows=1'

# --- Réseau européen de registres (commercial) -----------------------------
probe ebr             'https://www.ebr.org/'
