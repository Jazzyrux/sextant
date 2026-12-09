#!/usr/bin/env bash
# Sonde HTTP de la passe 3 — licences, registres nationaux, second niveau AO.
# Cellule SOURCES (ATLAS/Sextant). Une URL, une fois, sans compte, sans cle, sans CAPTCHA franchi.
# Usage : bash data/sources/probe-regions.sh [dossier_de_sortie] [prefixe_d_id]
# Sortie : <dossier>/probe3.tsv (id, url, http, taille, content_type, url_effective, checked_at_utc)
#          <dossier>/<id>.body  <dossier>/<id>.err
set -u
OUT="${1:-/tmp/sources-probe3}"
# Deuxieme argument facultatif : ne rejouer que les ids qui commencent par ce prefixe.
FILTER="${2:-}"
mkdir -p "$OUT"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
TSV="$OUT/probe3.tsv"
[ -f "$TSV" ] || printf 'id\turl\thttp\tsize\tcontent_type\turl_effective\tchecked_at_utc\n' > "$TSV"

probe() {
  id="$1"; url="$2"
  if [ -n "$FILTER" ]; then case "$id" in "$FILTER"*) ;; *) return 0;; esac; fi
  meta=$(curl -g -sS -m 35 -L -A "$UA" -o "$OUT/$id.body" \
    -w '%{http_code}\t%{size_download}\t%{content_type}\t%{url_effective}' \
    "$url" 2> "$OUT/$id.err") || true
  [ -n "$meta" ] || meta=$(printf '000\t0\t\t%s' "$url")
  printf '%s\t%s\t%s\t%s\n' "$id" "$url" "$meta" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$TSV"
  printf '%-24s %s\n' "$id" "$meta"
}

# --- 1. Licences : places de marche (L08 a L14) ---------------------------
probe lic-wb-catalog   'https://datacatalog.worldbank.org/public-licenses'
probe lic-wb-terms     'https://www.worldbank.org/en/about/legal/terms-of-use'
probe lic-wb-api       'https://datahelpdesk.worldbank.org/knowledgebase/articles/1886715-terms-of-use'
probe lic-un-use       'https://data.un.org/Host.aspx?Content=UNdataUse'
probe lic-un-terms     'https://www.un.org/en/about-us/terms-of-use'
probe lic-un-sdgapi    'https://unstats.un.org/SDGAPI/swagger/v1/swagger.json'
probe lic-au-terms     'https://data.gov.au/page/terms-of-use'
probe lic-au-list      'https://data.gov.au/data/api/3/action/licence_list'
probe lic-eu-notice    'https://data.europa.eu/en/legal-notice'
probe lic-eu-terms     'https://data.europa.eu/en/terms-and-conditions'
probe lic-eu-list      'https://data.europa.eu/api/hub/search/licence_list'
probe lic-pt-terms     'https://dados.gov.pt/pt/pages/termos/'
probe lic-pt-api       'https://dados.gov.pt/api/1/datasets/?q=empresas&page_size=1'
probe lic-af-about     'https://open.africa/about'
probe lic-af-list      'https://africaopendata.org/api/3/action/licence_list'

# --- 1 bis. Licences : couches refusees (L04, L05, L07, L12, L15) ---------
probe lic-oc-terms     'https://opencorporates.com/legal/terms'
probe lic-oc-api-terms 'https://api.opencorporates.com/documentation/Terms-of-Service'
probe lic-oc-licence   'https://opencorporates.com/legal'
probe lic-ej-notice    'https://e-justice.europa.eu/content_legal_notice-46-en.do'
probe lic-ej-data      'https://e-justice.europa.eu/content_data_protection-46-en.do'
probe lic-us-policy    'https://catalog.data.gov/policy'
probe lic-us-notice    'https://www.data.gov/privacy-policy'
probe lic-ebr-terms    'https://www.ebr.org/terms'
probe lic-ebr-root     'https://ebr.org/'

# --- 2. Registres nationaux : UE / EEE ------------------------------------
probe de-handelsreg    'https://www.handelsregister.de/rp_web/mask.do?Typ=e'
probe de-unternehmen   'https://www.unternehmensregister.de/ureg/'
probe fr-annuaire      'https://annuaire-entreprises.data.gouv.fr/'
probe fr-inpi          'https://data.inpi.fr/'
probe es-registradores 'https://www.registradores.org/'
probe it-registro      'https://www.registroimprese.it/'
probe nl-kvk           'https://www.kvk.nl/zoeken/'
probe eu-bris-form     'https://webgate.ec.europa.eu/bris/rules.do?lang=fr'
probe eu-ejustice-eu   'https://e-justice.europa.eu/topics/registers-business-insolvency-land/business-registers-eu-countries_en'

# --- 2 bis. Registres nationaux : Afrique hors Angola ---------------------
probe za-cipc          'https://www.cipc.co.za/'
probe za-bizportal     'https://www.bizportal.gov.za/'
probe ke-brs           'https://brs.ecitizen.go.ke/'
probe ng-cac-search    'https://search.cac.gov.ng/'
probe ng-cac           'https://www.cac.gov.ng/'
probe ma-ompic         'https://www.ompic.ma/'
probe eg-gafi          'https://www.gafi.gov.eg/'

# --- 2 ter. Registres nationaux : Oceanie hors Australie ------------------
probe nz-companies     'https://companies-register.companiesoffice.govt.nz/'
probe nz-nzbn          'https://www.nzbn.govt.nz/'
probe nz-nzbn-api      'https://api.business.govt.nz/services/v4/nzbn/entities?search-term=air'
probe fj-frca          'https://www.frca.org.fj/'
probe pg-ipa           'https://www.ipa.gov.pg/'

# --- 3. Second niveau par entreprise : Angola -----------------------------
probe ao-gue-pub       'https://gue.gov.ao/portal/publicacao'
probe ao-gue-consulta  'https://gue.gov.ao/portal/publicacao?nome=SONANGOL'
probe ao-gue-raiz      'https://gue.gov.ao/'
probe ao-agt           'https://www.agt.minfin.gov.ao/'
probe ao-agt-nif       'https://www.agt.minfin.gov.ao/PortalAGT/Pages/Validar-NIF.aspx'
probe ao-pc            'https://www.portaldocidadao.gov.ao/'
probe ao-inapem        'https://www.inapem.gov.ao/'
probe ao-gleif-ao      'https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalAddress.country%5D=AO&page%5Bsize%5D=1'
probe ao-oc-ao         'https://opencorporates.com/companies/ao'
probe ao-oc-search     'https://api.opencorporates.com/v0.4/companies/search?q=sonangol'

# --- 4. Passe de precision : licence lisible, jeu de donnees, compteurs LEI ---
probe p4-oc-tou        'https://opencorporates.com/terms-of-use/'
probe p4-eu-about      'https://data.europa.eu/en/about'
probe p4-eu-ds         'https://data.europa.eu/api/hub/search/search?q=company%20register&limit=1'
probe p4-au-ds         'https://data.gov.au/data/api/3/action/package_search?q=ABN&rows=1'
probe p4-af-ds         'https://africaopendata.org/api/3/action/package_search?q=company&rows=1'
probe p4-us-catalog    'https://catalog.data.gov/dataset?q=business+register'
probe p4-ej-home       'https://e-justice.europa.eu/home.do?plang=en'
probe p4-za-eservices  'https://eservices.cipc.co.za/'
probe p4-za-search     'https://eservices.cipc.co.za/Search.aspx'
probe p4-ke-login      'https://brs.ecitizen.go.ke/auth/login'
probe p4-ng-pre        'https://pre.cac.gov.ng/'
probe p4-nzbn-api5     'https://api.business.govt.nz/services/v5/nzbn/entities?search-term=air'
probe p4-fj-registry   'https://www.registry.gov.fj/'
probe p4-ao-gue-api    'https://gue.gov.ao/portal/api/publicacao?nome=SONANGOL'
probe p4-ao-gue-rest   'https://gue.gov.ao/api/publicacao?nome=SONANGOL'
probe p4-ao-cidadao    'https://cidadao.gov.ao/'
probe p4-ao-agt        'https://agt.gov.ao/'
probe p4-ao-minjusdh   'https://www.minjusdh.gov.ao/'

# --- 6. Licence : pages de repli (redirections suivies a la main) ---------
probe p6-oc-2           'https://opencorporates.com/terms-of-use-2/'
probe p6-eu-tou         'https://data.europa.eu/en/terms-of-use'
probe p6-eu-legal2      'https://data.europa.eu/en/legal-notice-full'
probe p6-au-about       'https://data.gov.au/about'
probe p6-eu-licence     'https://data.europa.eu/api/hub/search/search?q=handelsregister&limit=1&facets=licence'
probe p6-ao-gue-post    'https://gue.gov.ao/portal/publicacao/sonangol'

# --- 7. Derniere recherche de la licence du portail europeen ---------------
probe p7-eu-terms       'https://data.europa.eu/en/terms'
probe p7-eu-copyright   'https://data.europa.eu/en/copyright'
probe p7-eu-about2      'https://data.europa.eu/en/about-data-europa'
probe p7-za-search-get  'https://eservices.cipc.co.za/Search.aspx?e=SONANGOL'

# --- 5. Compteurs LEI par pays (meme filtre que L01) ----------------------
for cc in DE FR ES IT NL ZA KE NG MA EG NZ PG; do
  probe "p5-lei-$cc" "https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalAddress.country%5D=$cc&page%5Bsize%5D=1"
done
