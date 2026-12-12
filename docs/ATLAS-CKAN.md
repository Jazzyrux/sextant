# Atlas CKAN — inventaire et couches

Généré le 2026-11-28T04:25:02.091Z à partir de l'inventaire des portails
(`.gev/pipeline/ckan/survey.json`), de la découverte des ressources GeoJSON
(`.gev/pipeline/atlas/discovery.json`) et des couches réellement chargées
(`.gev/pipeline/atlas/`). Les chiffres sont mesurés, pas estimés à la main.

## Ce qui a été mesuré

- **39 portails** visités, **19 joignables**,
  **20 en échec** (consignés, jamais comptés comme vides).
- **415 450 jeux de données** dans le census (l'inventaire initial en annonçait 415 436 ; le portail suisse a grandi pendant la passe).
- **49 indicateurs mondiaux** publiés, **91 051 points** matérialisés
  sur **15 pays**, à partir de **84 jeux sources**.
- **18 portails** sur 19 rendent des points ; l'Ukraine n'a qu'un point
  d'ancrage national, faute de ressource lisible.

### Formats géo annoncés (tous portails joignables)

| Format | Ressources |
| --- | ---: |
| HTML | 147 810 |
| CSV | 129 137 |
| XML | 65 894 |
| PDF | 63 952 |
| JSON | 61 072 |
| ZIP | 60 107 |
| XLSX | 42 955 |
| 7Z | 21 941 |
| WMS | 20 963 |
| PNG | 18 929 |
| XLS | 16 244 |
| JSON-STAT | 14 167 |

## Analyse par pays

Le pays d'un portail est celui de son registre ; les portails locaux de
DataPortals sont rattachés à leur pays (une ville brésilienne compte pour le
Brésil). Le tableau ci-dessous est l'inventaire initial, avant le census ; les
comptes consolidés et les points du census sont dans la section suivante.

Les volumes sont annoncés par les portails ; les couches et les points sont
ceux réellement publiés au moment de l'inventaire.

| Pays | Portails joignables | Jeux | GeoJSON | WMS | WFS | Jeux sources | Points |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Australie (AU) | 1 | 142 871 | 4 971 | 13 903 | 4 759 | 4 | 3 034 |
| Brésil (BR) | 4 | 75 059 | 7 | 1 | 1 | 2 | 3 754 |
| Royaume-Uni (GB) | 1 | 60 843 | 3 542 | 1 266 | 322 | 17 | 14 965 |
| Canada (CA) | 1 | 48 364 | 0 | 1 228 | 80 | 4 | 2 715 |
| Ukraine (UA) | 1 | 36 882 | 60 | 0 | 0 | 3 | 1 440 |
| Irlande (IE) | 1 | 23 116 | 0 | 579 | 48 | 8 | 5 082 |
| Suisse (CH) | 1 | 16 235 | 1 207 | 3 986 | 1 969 | 8 | 45 747 |
| Hong Kong (HK) | 1 | 3 889 | 18 | 0 | 0 | 5 | 3 620 |
| Chili (CL) | 1 | 3 162 | 0 | 0 | 0 | 1 | 1 874 |
| Pakistan (PK) | 1 | 1 505 | 0 | 0 | 0 | 0 | 0 |
| Argentine (AR) | 1 | 1 237 | 25 | 0 | 0 | 4 | 3 579 |
| Israël (IL) | 1 | 1 221 | 34 | 0 | 0 | 1 | 1 336 |
| États-Unis (US) | 3 | 692 | 289 | 0 | 0 | 9 | 5 251 |
| Norvège (NO) | 1 | 360 | 113 | 0 | 0 | 7 | 7 426 |
| France (FR) | 1 | 77 741 | 27 995 jeux géo | — | — | 8 | 26 451 |
| Allemagne (DE) | 0 | 0 | 0 | 0 | 0 | 2 | 1 317 |
| Népal (NP) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Jersey (JE) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Palestine (PS) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Afrique du Sud (ZA) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

> **France, mesurée le 2026-12-12T22:54:52Z.** data.gouv.fr annonce 77 741
> jeux, tous lus en 78 pages ; 27 995 portent une ressource géographique et
> 339 sont en CC BY (l'annonce disait 77 736 et 338 : le portail a grandi).
> Les 26 451 points France sont la somme des cinq couches nationales mesurées
> ce jour (24 438) et des sources locales (2 013). Le chiffre 6 015, qui
> venait d'une somme de snapshots non versionnés, reste retiré : il n'est pas
> reproductible. Détail et fiches : `docs/FRANCE.md`.

## Portails non joignables

Ces portails ont répondu en erreur ou pas du tout lors de l'inventaire. Ils ne
sont ni comptés comme vides ni publiés ; leur état est conservé pour une
nouvelle tentative.

| Portail | Base | Erreur |
| --- | --- | --- |
| Alagoas em dados e informações | https://dados.al.gov.br | fetch failed |
| Brisbane Datastore | https://data.qld.gov.au/api | HTTP 404 |
| Dados abertos – Estado de MG | https://www.transparencia.mg.gov.br | HTTP 403 |
| Dados Abertos – Portal da Transparência de Pernambuco | https://web.transparencia.pe.gov.br | fetch failed |
| Dados abertos Distrito Federal | https://dados.df.gov.br | fetch failed |
| Dados Abertos Legislativos – Senado Federal | https://dadosabertos.senado.gov.br | HTTP 401 |
| Dados Abertos POA | https://www.datapoa.com.br | fetch failed |
| Dados Recife | https://dados.recife.pe.gov.br | fetch failed |
| data.rio | https://data.rio | fetch failed |
| Lincolnshire Open Data | https://lincolnshire.ckan.io | HTTP 404 |
| Minnesota Geospatial Commons | https://gisdata.mn.gov/api | Unexpected token '<', "<!DOCTYPE "... is not valid JSON |
| Open Data Nepal | https://opendatanepal.com/api | HTTP 404 |
| open NRW | https://open.nrw/api | HTTP 403 |
| Open-Government-Data-Portal Rheinland-Pfalz | https://www.daten.rlp.de/api | Unexpected token '<', "<!DOCTYPE "... is not valid JSON |
| opendata.gov.je | https://opendata.gov.je | fetch failed |
| OpenDataNI | https://admin.opendatani.gov.uk/api | HTTP 404 |
| Palestine Open Data Portal | https://www.opendata.ps | fetch failed |
| Portal da Transparência e Mobilidade Urbana de Natal | https://dados.natal.br | fetch failed |
| Portal de Dados Urbanos PPGAU UFF - Open data portal for Urban Resarch | https://portaldados.ppgau.uff.br | The operation was aborted due to timeout |
| vulekamali – South Africa budget data portal | https://data.vulekamali.gov.za | fetch failed |

## Découverte portail par portail

Chaque portail joignable a été interrogé en mode `discover` : ressources
GeoJSON annoncées, ressources réellement inspectées, ressources qui rendent des
points, total de points. Un portail à 0 est un portail sans GeoJSON lisible, pas
un portail vide : ses jeux restent dans l'inventaire.

| Portail | Base | Mode | GeoJSON annoncés | Inspectés | Rend points | Points | Jeux publiés |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| data.gov.au | https://data.gov.au/data | fq | 4 971 | 6 | 4 | 1 089 | 3 |
| open.canada.ca | https://open.canada.ca/data | text | 12 | 6 | 3 | 153 | 0 |
| data.gov.uk | https://data.gov.uk | fq | 3 542 | 8 | 3 | 285 | 15 |
| data.gov.ua | https://data.gov.ua | fq | 60 | 8 | 2 | 793 | 2 |
| data.gov.hk | https://data.gov.hk/en-data | fq | 18 | 8 | 4 | 65 | 4 |
| data.gov.il | https://data.gov.il | fq | 34 | 8 | 0 | 0 | 0 |
| datos.gob.cl | https://datos.gob.cl | fq | 0 | 0 | 0 | 0 | 0 |
| data.gov.ie | https://data.gov.ie | text | 1 206 | 8 | 7 | 1 620 | 7 |
| Analyze Boston | https://data.boston.gov | fq | 122 | 8 | 5 | 892 | 5 |
| Åpne data Stavangerregionen | https://opencom.no | fq | 113 | 8 | 6 | 4 159 | 6 |
| Dados Abertos TCE-RS | https://dados.tce.rs.gov.br | fq | 0 | 0 | 0 | 0 | 0 |
| Dados RS | https://dados.rs.gov.br | q | 0 | 0 | 0 | 0 | 0 |
| Datos Argentina | https://datos.gob.ar | q | 25 | 6 | 3 | 2 410 | 3 |
| Offene Behördendaten der Schweiz | https://ckan.opendata.swiss | fq | 1 207 | 3 | 2 | 395 | 0 |
| Open Data Pakistan | https://opendata.com.pk | fq | 0 | 0 | 0 | 0 | 0 |
| Portal de Dados Abertos – Prefeitura de Belo Horizonte | https://dados.pbh.gov.br | fq | 1 | 1 | 1 | 665 | 1 |
| Portal de Dados Abertos da Cidade de São Paulo | https://dados.prefeitura.sp.gov.br | fq | 6 | 6 | 0 | 0 | 0 |
| Santa Monica Open Data | https://data.santamonica.gov | fq | 2 | 2 | 2 | 26 | 2 |
| Western Pennsylvania Regional Data Center | https://data.wprdc.org | fq | 165 | 8 | 1 | 22 | 1 |

### Portails sans ressource ponctuelle exploitable

| Portail | Base | Inspectés | Motif |
| --- | --- | ---: | --- |
| data.gov.il | https://data.gov.il | 8 | HTTP 403 ; HTTP 403 |
| datos.gob.cl | https://datos.gob.cl | 0 | aucune ressource GeoJSON annoncée |
| Dados Abertos TCE-RS | https://dados.tce.rs.gov.br | 0 | aucune ressource GeoJSON annoncée |
| Dados RS | https://dados.rs.gov.br | 0 | aucune ressource GeoJSON annoncée |
| Open Data Pakistan | https://opendata.com.pk | 0 | aucune ressource GeoJSON annoncée |
| Portal de Dados Abertos da Cidade de São Paulo | https://dados.prefeitura.sp.gov.br | 6 | fichier au-delà du plafond ; aucune géométrie ponctuelle exploitable |

## Ressources rejetées et pourquoi

Une ressource qui ne rend pas de points n'est jamais publiée avec des
coordonnées inventées. Chaque rejet est conservé avec son motif.

| Portail | Ressource | Motif | URL |
| --- | --- | --- | --- |
| data.gov.au | Macedon Ranges Shire Township Boundaries | aucune géométrie ponctuelle exploitable | https://data.gov.au/data/dataset/f2f7f3f7-d702-4823-a6b5-822676a8aae9/resource/e36e33b8-59 |
| data.gov.au | Macedon Ranges Shire Trees | fichier de 14 Mo (plafond 6 Mo) | https://data.gov.au/data/dataset/0fa43ec5-d4d3-48f2-aa53-7879aad1d178/resource/ebc196ee-19 |
| open.canada.ca | Hydroclimatic atlas 2022 | fichier au-delà du plafond | https://www.donneesquebec.ca/recherche/dataset/8bc217ff-d25d-4f55-a9a7-ada3df4b29a7/resour |
| open.canada.ca | Results of the Intervention Plan for Drinking Water, Sewer and Road Network Assets (2023-2027) | fichier de 31 Mo (plafond 6 Mo) | https://donnees.montreal.ca/fr/dataset/5036e051-bd73-44ef-817e-b3893454d472/resource/c008f |
| open.canada.ca | 2018 Hydroclimatic Atlas | fichier au-delà du plafond | https://www.donneesquebec.ca/recherche/dataset/89c0b643-99af-4a23-9689-45628d8d742f/resour |
| data.gov.uk | UKCS offshore petroleum licence subareas by equity group holder (ED50) | collection vide | https://open-data-ukcs-transition.hub.arcgis.com/api/download/v1/items/7fbe40788f52431e8b6 |
| data.gov.uk | UKCS carbon storage licences - current (ETRS89) | collection vide | https://open-data-ukcs-transition.hub.arcgis.com/api/download/v1/items/8847b651ed664fb98e1 |
| data.gov.uk | UKCS offshore hydrocarbon fields (ED50) | collection vide | https://open-data-ukcs-transition.hub.arcgis.com/api/download/v1/items/ba65ebd6d39c4c9eb09 |
| data.gov.uk | UKCS offshore petroleum licences (ED50) | collection vide | https://open-data-ukcs-transition.hub.arcgis.com/api/download/v1/items/ca7fcab888dc402ca4e |
| data.gov.uk | UKCS carbon storage licences - current (ED50) | collection vide | https://open-data-ukcs-transition.hub.arcgis.com/api/download/v1/items/a2a2eace9a98455585a |
| data.gov.ua | Реєстр будівельної діяльності | HTTP 404 | http://gis.chervonograd-rada.gov.ua/api-user/data_publication.api?format=geojson&alias=mou |
| data.gov.ua | Перелік вулиць Чернівецької міської територіальної громади | aucune géométrie ponctuelle exploitable | https://data.gov.ua/dataset/2a54bf7b-6786-48e8-ae01-2f8072f8e469/resource/2dd98087-0a96-4e |
| data.gov.ua | Адресний реєстр Чернівецької міської територіальної громади | HTTP 404 | http://map.city.cv.ua/api-user/data_publication.api/addr_address/geojson |
| data.gov.ua | Реєстр інвестиційних об'єктів Чернівецької міської ради | HTTP 526 | http://map-city.cv.ua/api-user/data_publication.api?format=geojson&alias=inv_obj |
| data.gov.ua | 86.2. Гідротехнічні споруди: водовідведення | HTTP 403 | https://opendata-bc.gov.ua/dataset/f84a0778-fc83-4098-93ab-8655a913c0bb/resource/ec0ad9e7- |
| data.gov.ua | Дані містобудівного кадастру, у тому числі геопросторові дані | aucune géométrie ponctuelle exploitable | https://data.gov.ua/dataset/094c5789-7781-4cdd-9aa6-d86becd02763/resource/278b9a02-8260-4e |
| data.gov.hk | Legal/Validated Signboards Database | The operation was aborted due to timeout | https://static.csdi.gov.hk/csdi-webpage/download/f3c7c769b9e2537aa65a03346a385a15/geojson |
| data.gov.hk | Buildings Ordinance – Schedule 5 : Scheduled Areas | réponse non GeoJSON | https://static.csdi.gov.hk/csdi-webpage/download/95e4585ff3cd5222b3c79907ad71f3d8/geojson |
| data.gov.hk | Geo-Community Database iGeoCom | fetch failed | https://open.hkmapservice.gov.hk/OpenData/directDownload?productName=iGeoCom&sheetName=iGe |
| data.gov.hk | 3D Indoor Network | réponse non GeoJSON | https://portal.csdi.gov.hk/geoportal/?lang=en&datasetId=landsd_rcd_1742809197336_78665 |
| data.gov.il | עצים | HTTP 403 | https://data.gov.il/dataset/5944b454-751c-4604-94d6-e676d7d34612/resource/d4c483d1-42b7-45 |
| data.gov.il | אתרי טבע עירוני | HTTP 403 | https://data.gov.il/dataset/b795e2e0-491e-4040-877e-f3681917f8be/resource/b082e394-2e9f-45 |
| data.gov.il | עמודי תאורה | HTTP 403 | https://data.gov.il/dataset/7edbd028-9704-440c-a1b6-a0ed566081bc/resource/76bdc5f9-373a-48 |
| data.gov.il | תחנות מוניות | HTTP 403 | https://data.gov.il/dataset/001c72e3-cead-42ac-ac5c-17287aabf285/resource/f9e66724-2237-41 |
| data.gov.il | התו הסגול | HTTP 403 | https://data.gov.il/dataset/fffada0a-b021-4629-9244-bc5e301f23d5/resource/4d7d86ef-dff2-49 |
| data.gov.il | בתי כנסת בעיר באר-שבע | HTTP 403 | https://data.gov.il/dataset/dae759e1-aa71-421a-8649-b8974a82bf2d/resource/b1c5f975-1ba2-4b |
| data.gov.il | מתקני ספורט בבאר-שבע | HTTP 403 | https://data.gov.il/dataset/d25f8679-13bc-4082-bf6e-6156e1d2df60/resource/ef828426-99d7-44 |
| data.gov.il | צופרים בעיר באר שבע | HTTP 403 | https://data.gov.il/dataset/566c2420-1b00-4813-8a75-c6d8750c5ec8/resource/b4466330-c32c-40 |
| data.gov.ie | DLR Roads and Streets | aucune géométrie ponctuelle exploitable | https://data.smartdublin.ie/dataset/c5afdce9-fe78-4144-8d0a-22b8f9cfef1b/resource/07806952 |
| Analyze Boston | Live Street Address Management (SAM) Addresses | réponse non GeoJSON | https://data.boston.gov/dataset/fc9562ca-02df-40bf-b4db-a36effb52ccc/resource/b47e9a94-44d |
| Analyze Boston | BPRD Trees | fichier de 31 Mo (plafond 6 Mo) | https://data.boston.gov/dataset/e4c76e72-dcf1-40a0-b426-97c52214a9fe/resource/2f575489-e72 |
| Analyze Boston | Boston Street Segments (SAM System) | fichier de 21 Mo (plafond 6 Mo) | https://data.boston.gov/dataset/b9b8b634-f28a-410f-9727-b53d0d006308/resource/e850cfd2-2c6 |
| Åpne data Stavangerregionen | Kommunegrense Stavanger | aucune géométrie ponctuelle exploitable | https://opencom.no/dataset/5959d00e-bdd0-410d-be20-b165f0bf574b/resource/f5086ba1-4b2c-4c6 |
| Åpne data Stavangerregionen | Sykkelruter Stavanger | collection vide | https://opencom.no/dataset/8113c645-840b-4cb3-adec-ffdcf7d1c07b/resource/4baffcde-f2ec-4cb |
| Datos Argentina | Registro Nacional de Barrios Populares | HTTP 502 | https://archivo.infraestructura.gob.ar/dataset/ssisu/20231205_info_publica.geojson |
| Datos Argentina | Relevamiento Nacional de Zonas Estratégicas de Producción de Alimentos | HTTP 502 | https://archivo.infraestructura.gob.ar/dataset/ssisu/renazepa-datos-geojson |
| Datos Argentina | Terminales Automáticas SUBE | coordonnées nulles | https://datos.transporte.gob.ar/dataset/fb9311f5-b99a-4746-b7c5-eace0035008c/resource/e2a6 |
| Offene Behördendaten der Schweiz | [object Object] | fichier de 13 Mo (plafond 6 Mo) | https://data.geo.admin.ch/ch.bazl.einschraenkungen-drohnen/einschraenkungen-drohnen/einsch |
| Portal de Dados Abertos da Cidade de São Paulo | Ações de Regularização Fundiária | fichier au-delà du plafond | https://dados.prefeitura.sp.gov.br/dataset/4ffe7308-5e7a-490b-af2f-d6aa70da9aca/resource/9 |
| Portal de Dados Abertos da Cidade de São Paulo | Reformas em Conjuntos Habitacionais | aucune géométrie ponctuelle exploitable | https://dados.prefeitura.sp.gov.br/dataset/59bcd15a-3887-4365-bb08-581040fbf40f/resource/3 |
| Portal de Dados Abertos da Cidade de São Paulo | Obra de Urbanização em Assentamento Precário | aucune géométrie ponctuelle exploitable | https://dados.prefeitura.sp.gov.br/dataset/9d3d08cc-4f8b-4c93-8ce6-9ed2ed0a0906/resource/5 |
| Portal de Dados Abertos da Cidade de São Paulo | Empreendimento Habitacional | fichier au-delà du plafond | https://dados.prefeitura.sp.gov.br/dataset/b1b91cfe-e02d-41c2-b39a-acf0292d9c21/resource/a |
| Portal de Dados Abertos da Cidade de São Paulo | Cortiços no Município de São Paulo | aucune géométrie ponctuelle exploitable | https://dados.prefeitura.sp.gov.br/dataset/1efbd147-a336-4025-9762-1cced6f9b0ec/resource/8 |
| Portal de Dados Abertos da Cidade de São Paulo | EQUIPAMENTOS DE SEGURANÇA URBANA | réponse non GeoJSON | https://dados.prefeitura.sp.gov.br/dataset/9964e2c9-7183-4f2c-bc8d-9fe8a4587985/resource/f |
| Western Pennsylvania Regional Data Center | Pittsburgh PLI/DOMI/ES Violations Report | fichier de 246 Mo (plafond 6 Mo) | https://data.wprdc.org/dataset/d660edf8-9157-45ad-a282-50822badfaae/resource/ca507d2c-8311 |
| Western Pennsylvania Regional Data Center | Condemned and Dead-End Properties | aucune géométrie ponctuelle exploitable | https://data.wprdc.org/dataset/f9006efd-eac0-467a-a0d2-3b3a9a59cd39/resource/e8f6f782-de70 |
| Western Pennsylvania Regional Data Center | Pittsburgh Regional Transit Stops | fichier de 6 Mo (plafond 6 Mo) | https://data.wprdc.org/dataset/33d5f44b-5315-4374-b3e3-e4246e8ad5c9/resource/d6e6ed6e-9220 |
| Western Pennsylvania Regional Data Center | Pittsburgh Regional Transit Transit Routes | fichier de 8 Mo (plafond 6 Mo) | https://data.wprdc.org/dataset/6be8185a-7fc3-48c7-9b8d-716602ea03f0/resource/4c3bf8b1-1bcd |
| Western Pennsylvania Regional Data Center | Allegheny County Addressing Street Centerlines | fichier de 146 Mo (plafond 6 Mo) | https://data.wprdc.org/dataset/34f6668d-130d-4e10-b49b-598c43b83d27/resource/3a5d16aa-f7fe |
| Western Pennsylvania Regional Data Center | Allegheny County Addressing Address Points | fichier de 572 Mo (plafond 6 Mo) | https://data.wprdc.org/dataset/4988ae5c-a677-4a7f-9bd0-e735c19a8ff3/resource/492a62fb-0560 |
| Western Pennsylvania Regional Data Center | Allegheny County Parcel Boundaries | fichier de 424 Mo (plafond 6 Mo) | https://data.wprdc.org/dataset/709e4e52-6f82-4cd0-a848-f3e2b3f5d22b/resource/3f50d47a-ab54 |

## Les indicateurs mondiaux

Chaque ligne est une **couche mondiale** de Sextant : un indicateur, plusieurs
sources pays, plusieurs niveaux territoriaux si la donnée le permet. Un pays
n'est jamais une couche. « Macro » est une famille, pas une couche.

Le réseau climat de Bâle, qui traverse la Suisse, l'Allemagne et la France, est
une seule couche `microclimate-stations` ; chaque station conserve son pays
source. Les entreprises ne sont **pas** une couche atlas : leur source unique
est le carnet Business Intelligence, alimenté en continu par les agents. Les
anciens instantanés `companies` (Calderdale + quatorze pays StarNet) ne sont
plus publiés comme une seconde lecture.

| Identifiant | Libellé | Pays sources | Sources | Niveaux | Points | Thème | Licence |
| --- | --- | --- | ---: | --- | ---: | --- | --- |
| `hospitals` | Hôpitaux | Royaume-Uni | 1 | Établissement (3) | 20 | sante | Licences par source |
| `fire-stations` | Casernes de pompiers | Royaume-Uni | 1 | Établissement (3) | 6 | secours | Licences par source |
| `gp-practices` | Cabinets de médecine générale | Royaume-Uni | 1 | Établissement (3) | 26 | sante | Licences par source |
| `dentists` | Dentistes | Royaume-Uni | 1 | Établissement (3) | 53 | sante | Licences par source |
| `care-homes` | Établissements de soins | Royaume-Uni | 1 | Établissement (3) | 56 | sante | Licences par source |
| `mental-health-services` | Services de santé mentale | Royaume-Uni | 1 | Établissement (3) | 60 | sante | Licences par source |
| `schools` | Écoles et collèges | France, Royaume-Uni | 2 | Établissement (3) | 465 | education | Licences par source |
| `ev-charging` | Bornes de recharge électrique | Suisse, Royaume-Uni | 2 | Site (3) | 216 | mobilite | Licences par source |
| `bus-stops` | Arrêts de bus | Royaume-Uni | 1 | Site (3) | 1 025 | mobilite | Licences par source |
| `food-banks` | Banques alimentaires | Royaume-Uni | 1 | Site (3) | 7 | solidarite | Licences par source |
| `places-of-worship` | Lieux de culte | Royaume-Uni | 1 | Établissement (3) | 118 | patrimoine | Licences par source |
| `sports-clubs` | Clubs sportifs | Royaume-Uni | 1 | Site (3) | 137 | loisir | Licences par source |
| `green-space-access` | Accès aux espaces verts et à la nature | Royaume-Uni, Norvège | 2 | Zone (2) | 1 405 | environnement | Licences par source |
| `public-parking` | Parkings publics | Suisse, France | 2 | Site (3) | 140 | mobilite | Licences par source |
| `waste-dumps` | Dépôts sauvages | Suisse | 1 | Site (3) | 32 471 | environnement | Licences par source |
| `graffiti` | Graffitis | Suisse | 1 | Site (3) | 8 832 | environnement | Licences par source |
| `microclimate-stations` | Stations microclimat | Suisse, Allemagne, France | 3 | Site (3) | 188 | environnement | Licences par source |
| `public-properties` | Patrimoine immobilier public | Hong Kong | 3 | Bâtiment (3) | 63 | immobilier_public | Licences par source |
| `waste-collection-points` | Points de collecte des déchets | Australie, Norvège | 2 | Site (3) | 4 077 | dechets | Licences par source |
| `planning-applications` | Demandes d'urbanisme | Australie | 1 | Site (3) | 263 | urbanisme | Licences par source |
| `water-quality` | Qualité de l'eau | Australie | 1 | Zone (2) | 29 | eau | Licences par source |
| `transit-equipment` | Équipements de transport | Canada | 1 | Site (3) | 33 | mobilite | Licences par source |
| `bike-parking` | Stationnements vélo | Irlande | 1 | Site (3) | 730 | mobilite | Licences par source |
| `speed-limits` | Panneaux de limitation de vitesse | Irlande | 1 | Site (3) | 743 | mobilite | Licences par source |
| `cultural-venues` | Lieux culturels et bibliothèques | Irlande | 2 | Site (3) | 17 | culture | Licences par source |
| `unfinished-housing` | Logements inachevés | Irlande | 1 | Bâtiment (3) | 60 | urbanisme | Licences par source |
| `bike-share` | Vélos en libre-service | France, Norvège | 2 | Site (3) | 1 781 | mobilite | Licences par source |
| `bike-repair` | Stations de réparation vélo | Irlande | 1 | Site (3) | 8 | mobilite | Licences par source |
| `advertising` | Supports publicitaires | Ukraine | 1 | Site (3) | 773 | urbanisme | Licences par source |
| `park-entrances` | Entrées de parc sans marches | États-Unis | 1 | Site (3) | 394 | accessibilite | Licences par source |
| `accessible-parks` | Parcs accessibles | États-Unis | 1 | Site (3) | 266 | accessibilite | Licences par source |
| `petrol-stations` | Stations-service | Royaume-Uni | 1 | Site (3) | 30 | energie | Licences par source |
| `administrative-areas` | Découpage administratif | Argentine, Canada, Norvège | 4 | Province (1), Collectivité locale / secteur / zone postale (2) | 2 499 | administrations | Licences par source |
| `urban-projects` | Projets urbains | Brésil | 1 | Site (3) | 665 | urbanisme | Licences par source |
| `air-quality-observations` | Qualité de l'air — mesures publiées | Canada, États-Unis | 2 | Zone de qualité (1), Station de mesure (3) | 29 | environnement | Licences par source |
| `carbon-storage-licences` | Licences de stockage carbone | Royaume-Uni | 1 | Zone (2) | 25 | energie | Licences par source |
| `petroleum-licences` | Licences pétrolières onshore | Royaume-Uni | 1 | Zone (2) | 230 | energie | Licences par source |
| `street-performers` | Cliqueurs de Loutsk | Ukraine | 1 | Site (3) | 20 | culture | Licences par source |
| `roadworks` | Travaux routiers | Hong Kong | 1 | Site (3) | 2 | mobilite | Licences par source |
| `geosites` | Sites géologiques | Irlande | 1 | Site (3) | 62 | patrimoine | Licences par source |
| `population` | Population | États-Unis | 3 | Ville (1), Quartier (2), Secteur de recensement (3) | 232 | administrations | Licences par source |
| `bathing-temperature` | Températures de baignade | Norvège | 1 | Site (3) | 2 | environnement | Licences par source |
| `resident-parking` | Stationnement résidentiel | Norvège | 1 | Zone (2) | 142 | mobilite | Licences par source |
| `parking-rules` | Règlement de stationnement | Suisse | 1 | Zone (2) | 8 | mobilite | Licences par source |
| `community-actors` | Acteurs communautaires | Argentine | 1 | Site (3) | 82 | solidarite | Licences par source |
| `zoning-plan` | Plan directeur communal | Suisse | 1 | Zone (2) | 1 156 | urbanisme | Licences par source |
| `asthma-prevalence` | Prévalence de l'asthme | États-Unis | 1 | Zone (2) | 19 | sante | Licences par source |
| `tree-canopy` | Couverture arborée | États-Unis | 1 | Zone (2) | 7 | environnement | Licences par source |

## Sources internes des indicateurs

Ces jeux ne sont pas des couches publiques : ce sont les briques d'un
indicateur mondial. Chacun ne porte qu'un pays ; sa licence et son niveau
restent attachés à ses points.

| Source | Indicateur | Libellé | Pays | Niveau | Points | Jeu | Licence |
| --- | --- | --- | --- | --- | ---: | --- | --- |
| `trafford-hospitals` | `hospitals` | Hôpitaux | Royaume-Uni | Établissement | 20 | Trafford Council — Hospitals | OGL v3.0 |
| `trafford-fire-stations` | `fire-stations` | Casernes de pompiers | Royaume-Uni | Établissement | 6 | Trafford Council — Fire Stations | OGL v3.0 |
| `trafford-gp` | `gp-practices` | Cabinets de médecine générale | Royaume-Uni | Établissement | 26 | Trafford Data Lab — General Practices | OGL v3.0 |
| `trafford-dentists` | `dentists` | Dentistes | Royaume-Uni | Établissement | 53 | Trafford Data Lab — Dentists | OGL v3.0 |
| `trafford-care-homes` | `care-homes` | Établissements de soins | Royaume-Uni | Établissement | 56 | Trafford Data Lab — Care Homes | OGL v3.0 |
| `trafford-mental-health` | `mental-health-services` | Services de santé mentale | Royaume-Uni | Établissement | 60 | Trafford Data Lab — Mental Health Services | OGL v3.0 |
| `trafford-schools` | `schools` | Écoles et collèges | Royaume-Uni | Établissement | 103 | Trafford Data Lab — Schools and Colleges | OGL v3.0 |
| `trafford-ev-charging` | `ev-charging` | Bornes de recharge électrique | Royaume-Uni | Site | 50 | Trafford Data Lab — Electric Vehicle Charging Locations | OGL v3.0 |
| `trafford-bus-stops` | `bus-stops` | Arrêts de bus | Royaume-Uni | Site | 1 025 | Trafford Data Lab — Bus Stops | OGL v3.0 |
| `trafford-food-banks` | `food-banks` | Banques alimentaires | Royaume-Uni | Site | 7 | Trafford Data Lab — Food Banks | OGL v3.0 |
| `trafford-worship` | `places-of-worship` | Lieux de culte | Royaume-Uni | Établissement | 118 | Trafford Data Lab — Places of Worship | OGL v3.0 |
| `trafford-sports-clubs` | `sports-clubs` | Clubs sportifs | Royaume-Uni | Site | 137 | Trafford Data Lab — Sports Clubs | OGL v3.0 |
| `trafford-green-access` | `green-space-access` | Accès aux espaces verts et à la nature | Royaume-Uni | Zone | 893 | Trafford Data Lab — Greenspace Access Points | OGL v3.0 |
| `basel-parking` | `public-parking` | Parkings publics | Suisse | Site | 15 | Standorte der öffentlichen Parkhäuser Basel | OGD Basel-Stadt |
| `basel-ev-charging` | `ev-charging` | Bornes de recharge électrique | Suisse | Site | 166 | Standorte der IWB Ladestationen für Elektroautos | OGD Basel-Stadt |
| `basel-waste` | `waste-dumps` | Dépôts sauvages | Suisse | Site | 32 471 | Wilde Abfall-Deponien | OGD Basel-Stadt |
| `basel-graffiti` | `graffiti` | Graffitis | Suisse | Site | 8 832 | Sprayereien | OGD Basel-Stadt |
| `basel-climate` | `microclimate-stations` | Stations microclimat | Suisse | Site | 171 | Standorte Messstationen Smart Climate Luftklima | OGD Basel-Stadt |
| `basel-climate-de` | `microclimate-stations` | Stations microclimat | Allemagne | Site | 15 | Standorte Messstationen Smart Climate Luftklima | OGD Basel-Stadt |
| `basel-climate-fr` | `microclimate-stations` | Stations microclimat | France | Site | 2 | Standorte Messstationen Smart Climate Luftklima | OGD Basel-Stadt |
| `hk-gpa-properties` | `public-properties` | Patrimoine immobilier public | Hong Kong | Bâtiment | 46 | Properties managed by Government Property Agency | Données ouvertes du gouvernement de Hong Kong |
| `hk-surplus-accommodation` | `public-properties` | Patrimoine immobilier public | Hong Kong | Bâtiment | 13 | Surplus Government Accommodation Available for Leasing | Données ouvertes du gouvernement de Hong Kong |
| `au-kingston-bins` | `waste-collection-points` | Points de collecte des déchets | Australie | Site | 797 | Kingston City Council Public Bins | CC BY 3.0 AU |
| `au-kingston-planning` | `planning-applications` | Demandes d'urbanisme | Australie | Site | 263 | Kingston City Council Active Planning Applications | CC BY 3.0 AU |
| `au-wimmera-water` | `water-quality` | Qualité de l'eau | Australie | Zone | 29 | Wimmera CMA Water Quality Assessments | CC BY 3.0 AU |
| `ca-artm-equipment` | `transit-equipment` | Équipements de transport | Canada | Site | 33 | ARTM — Metropolitan equipment | CC BY 4.0 |
| `ie-dlr-bike-parking` | `bike-parking` | Stationnements vélo | Irlande | Site | 730 | Bicycle Parking Stands DLR | CC BY 4.0 |
| `ie-dlr-speed-signs` | `speed-limits` | Panneaux de limitation de vitesse | Irlande | Site | 743 | Speed Signs DLR | CC BY 4.0 |
| `ie-dlr-libraries` | `cultural-venues` | Lieux culturels et bibliothèques | Irlande | Site | 8 | Libraries DLR | CC BY 4.0 |
| `ie-dlr-arts-venues` | `cultural-venues` | Lieux culturels et bibliothèques | Irlande | Site | 9 | Arts Venues DLR | CC BY 4.0 |
| `ie-dlr-unfinished-housing` | `unfinished-housing` | Logements inachevés | Irlande | Bâtiment | 60 | DLR Unfinished Housing | CC BY 4.0 |
| `no-rogaland-bike-share` | `bike-share` | Vélos en libre-service | Norvège | Site | 257 | Bysykler Rogaland | NLOD |
| `no-stavanger-underground-bins` | `waste-collection-points` | Points de collecte des déchets | Norvège | Site | 3 280 | Nedgravde containere | NLOD |
| `no-stavanger-outdoor-access` | `green-space-access` | Accès aux espaces verts et à la nature | Norvège | Zone | 512 | Innfallsporter til friluftsliv i Stavanger | NLOD |
| `ua-chernivtsi-advertising` | `advertising` | Supports publicitaires | Ukraine | Site | 773 | Інформація про рекламні засоби Чернівецької міської територіальної громади | Creative Commons Attribution 4.0 |
| `us-boston-park-entrances` | `park-entrances` | Entrées de parc sans marches | États-Unis | Site | 394 | BPRD Stair Free Park Entrances | Open Data Policy — Boston |
| `gb-petrol-stations` | `petrol-stations` | Stations-service | Royaume-Uni | Site | 30 | Petrol Filling Stations — Wigan Council | OGL v3.0 |
| `ar-local-governments` | `administrative-areas` | Découpage administratif | Argentine | Collectivité locale / secteur / zone postale | 2 304 | REFEGLO — Registro Federal de Gobiernos Locales | Licence ouverte — données ouvertes Argentine |
| `br-belo-horizonte-urban-projects` | `urban-projects` | Projets urbains | Brésil | Site | 665 | PBH — Estudo de Impacto de Vizinhança (publié sous « Teste de Publicacao Genso ») | Licence ouverte — Prefeitura de Belo Horizonte |
| `ca-artm-sectors` | `administrative-areas` | Découpage administratif | Canada | Collectivité locale / secteur / zone postale | 113 | ARTM — Municipal sectors of the OD 2013 survey | CC BY 4.0 |
| `ca-bc-air-zones` | `air-quality-observations` | Qualité de l'air — mesures publiées | Canada | Zone de qualité | 7 | British Columbia Air Zones | Open Government Licence — British Columbia |
| `gb-carbon-storage-licences` | `carbon-storage-licences` | Licences de stockage carbone | Royaume-Uni | Zone | 25 | UKCS Carbon Storage Licences (WGS84) | OGL v3.0 |
| `gb-onshore-petroleum-licences` | `petroleum-licences` | Licences pétrolières onshore | Royaume-Uni | Zone | 230 | UKCS Onshore Petroleum Licences (WGS84) | OGL v3.0 |
| `ua-lutsk-shouters` | `street-performers` | Cliqueurs de Loutsk | Ukraine | Site | 20 | Луцькі кликуни | Données ouvertes ukrainiennes |
| `hk-domestic-properties` | `public-properties` | Patrimoine immobilier public | Hong Kong | Bâtiment | 4 | Domestic Properties Available for Leasing under the purview of GPA | Données ouvertes du gouvernement de Hong Kong |
| `hk-roadworks` | `roadworks` | Travaux routiers | Hong Kong | Site | 2 | Roadworks location data | Données ouvertes du gouvernement de Hong Kong |
| `ie-dlr-bike-maintenance` | `bike-repair` | Stations de réparation vélo | Irlande | Site | 8 | Bicycle Maintenance Stands DLR | CC BY 4.0 |
| `ie-wicklow-geosites` | `geosites` | Sites géologiques | Irlande | Site | 62 | Wicklow County Geological Sites CDP 2016–2022 | CC BY 4.0 |
| `us-boston-population-city` | `population` | Population | États-Unis | Ville | 1 | Boston Population Estimates 2025 — City | Open Data Policy — Boston |
| `us-boston-population-tracts` | `population` | Population | États-Unis | Secteur de recensement | 207 | Boston Population Estimates 2025 — Census tracts | Open Data Policy — Boston |
| `us-boston-population-neighborhoods` | `population` | Population | États-Unis | Quartier | 24 | Boston Population Estimates 2025 — Neighborhoods | Open Data Policy — Boston |
| `us-boston-accessible-parks` | `accessible-parks` | Parcs accessibles | États-Unis | Site | 266 | BPRD Accessible Park Details Augmented | Open Data Policy — Boston |
| `no-stavanger-bathing` | `bathing-temperature` | Températures de baignade | Norvège | Site | 2 | Badetemperaturer Stavanger levert av Yr | NLOD — données ouvertes norvégiennes |
| `no-stavanger-resident-parking` | `resident-parking` | Stationnement résidentiel | Norvège | Zone | 142 | Boligsoneparkering i Stavanger | NLOD — données ouvertes norvégiennes |
| `no-stavanger-postal-areas` | `administrative-areas` | Découpage administratif | Norvège | Collectivité locale / secteur / zone postale | 58 | Postnummerområder Stavanger | NLOD — données ouvertes norvégiennes |
| `ar-provinces` | `administrative-areas` | Découpage administratif | Argentine | Province | 24 | Servicio de normalización de direcciones y unidades territoriales | Licence ouverte — données ouvertes Argentine |
| `ar-community-actors` | `community-actors` | Acteurs communautaires | Argentine | Site | 82 | Comunidad Abierta — actores | Licence ouverte — données ouvertes Argentine |
| `ch-zug-parking-rules` | `parking-rules` | Règlement de stationnement | Suisse | Zone | 8 | Parkplatzreglement Stadt Zug | Open Government Data — canton de Zoug |
| `ch-zug-richtplan` | `zoning-plan` | Plan directeur communal | Suisse | Zone | 1 156 | Kommunaler Richtplan Stadt Zug | Open Government Data — canton de Zoug |
| `us-santa-monica-asthma` | `asthma-prevalence` | Prévalence de l'asthme | États-Unis | Zone | 19 | EPH Asthma | Open Data — Santa Monica |
| `us-santa-monica-canopy` | `tree-canopy` | Couverture arborée | États-Unis | Zone | 7 | OSLU Canopy Coverage | Open Data — Santa Monica |
| `us-allegheny-air-quality` | `air-quality-observations` | Qualité de l'air — mesures publiées | États-Unis | Station de mesure | 22 | Allegheny County Air Quality | Open Data — WPRDC |
| `fr-paris-schools` | `schools` | Écoles et collèges | France | Établissement | 362 | Ville de Paris — Établissements scolaires, écoles élémentaires (2025-2026) | Open Database License (ODbL) |
| `fr-paris-public-parking` | `public-parking` | Parkings publics | France | Site | 125 | Ville de Paris — Stationnement en ouvrage | Open Database License (ODbL) |
| `fr-paris-bike-share` | `bike-share` | Vélos en libre-service | France | Site | 1 524 | Ville de Paris — Vélib’ stations | Open Database License (ODbL) |

## Census exhaustif des 19 portails

Le census (`services/pipeline/ckanCensus.mjs`, CLI `scripts/ckan-census.mjs`)
inventorie chaque jeu, puis l'examine un par un. État mesuré le 28 novembre 2026 :

| Mesure | Valeur |
| --- | ---: |
| Jeux dans SQLite | 415 450 |
| Jeux examinés | 415 450 |
| Jeux connectés à un point réel | 225 928 |
| Jeux sans position lisible (`no-location`) | 179 221 |
| Jeux sans ressource localisable (`country-anchor`) | 10 299 |
| Points de la couche `statistical-observations` | 23 235 |
| Sources CKAN de cette couche | 19 |
| Jeux relus en ligne après la passe hors ligne | 1 840 |
| Jeux reconnectés par cette lecture réelle | 410 |
| Jeux encore `no-location` avec une raison de lecture en ligne | 1 430 |

Les 19 sources sont agrégées dans **une seule couche mondiale** ; aucune
couche pays n'est créée. Les points d'un même lieu sont fusionnés avec
`datasetCount` et la liste des jeux, pour ne pas répéter 73 000 fois le même
centroïde. Un jeu sans position garde son pays, sa licence et sa raison ; il
n'est jamais déplacé vers une coordonnée inventée.

La passe d'examen hors ligne lit le titre, la couverture spatiale et les
métadonnées. Elle relie notamment les jeux statistiques dont le titre nomme
une commune. Les ressources GeoJSON, ArcGIS, datastore et tabulaires sont lues
en mode en ligne ; une passe profonde peut être relancée sur les jeux
prioritaires sans position :

```bash
node scripts/ckan-census.mjs status
node scripts/ckan-census-drain.mjs --offline --limit 25000 --concurrency 8
node scripts/ckan-census.mjs examine --retry --status no-location \
  --max-priority 90 --limit 5000 --concurrency 4
node scripts/ckan-census-online.mjs --limit 600 --concurrency 6
node scripts/ckan-census.mjs atlas --max-points 5000
node scripts/atlas-sql.mjs ingest --force
```

Le portail suisse plafonne la pagination profonde à 10 000 ; le backfill lit
des fenêtres indépendantes triées par `metadata_modified` et `name` pour
couvrir les 16 249 jeux. Les autres portails se lisent page par page avec
reprise sur `next_start`.

## Brancher une nouvelle source

1. Décrire le jeu source dans `SOURCE_LAYER_DEFS` (`services/pipeline/atlas.mjs`) :
   pays, portail, ressource GeoJSON, licence et correspondance des champs.
2. Ajouter son identifiant aux `members` de l'indicateur dans
   `src/layers/atlas/indicators.js`, avec son niveau territorial.
3. Recharger le snapshot de la source puis relancer
   `node scripts/atlas-sql.mjs ingest` et la QA.

Le nombre de couches reste celui des indicateurs : aucune couche pays n'est
créée. Une source sans géométrie, sans nom ou hors bornes est refusée par le
chargeur et n'est jamais publiée comme un point inventé.

## Thèmes couverts

| Thème | Couches |
| --- | ---: |
| mobilite | 10 |
| environnement | 7 |
| sante | 6 |
| urbanisme | 5 |
| energie | 3 |
| solidarite | 2 |
| patrimoine | 2 |
| culture | 2 |
| accessibilite | 2 |
| administrations | 2 |
| secours | 1 |
| education | 1 |
| loisir | 1 |
| immobilier_public | 1 |
| dechets | 1 |
| eau | 1 |
| securite | 1 |
| entreprises | 1 |

## Règles de lecture

- **Une coordonnée absente reste absente.** Une géométrie illisible, hors
  bornes ou nulle est comptée dans `skipped` et n'est jamais placée à (0, 0).
- **Un polygone n'est pas un point.** Son centroïde est calculé et signalé
  (`positionEstimated: true`, `positionBasis: polygon-centroid`) ; le point
  issu d'une géométrie publiée garde `published-point`.
- **Un MultiPoint est réduit à sa moyenne**, également signalée comme estimée.
- **Un champ absent reste `null`.** Nom, commune, code postal et catégorie
  viennent des colonnes déclarées, sans complément inventé.
- **Tout point publié est chargé.** Le plafond de 5 000 points par requête a
  été levé : `points` est le total mesuré et stocké. La carte peut n'en
  dessiner qu'une partie au dézoom lorsqu'un indicateur a plusieurs niveaux
  territoriaux ; les niveaux fins apparaissent en zoomant.

## Granularité d'une couche

Une couche publique correspond à **un indicateur mondial**. Ses sources sont
les jeux localisés qui l'alimentent ; elles gardent leur pays, leur licence,
leur identifiant et leur niveau sur chaque point. Ajouter un pays consiste à
brancher une source supplémentaire sur l'indicateur existant, jamais à créer
une nouvelle couche.

Un indicateur peut porter plusieurs niveaux de territorialité : `population`
contient la ville, les quartiers et les secteurs de recensement de Boston ;
`administrative-areas` contient des provinces, des collectivités locales, des
secteurs municipaux et des zones postales ; `air-quality-observations`
contient des zones régionales et des stations de mesure. Au dézoom, les mailles larges restent
lisibles ; en zoomant, les mailles fines s'ajoutent. Deux indicateurs distincts
(stockage carbone et pétrole onshore) restent deux couches.

## Lecture SQLite (tracé)

Les données non temps réel de l’atlas peuvent être matérialisées une fois dans
`.gev/pipeline/atlas.sqlite` avec `node scripts/atlas-sql.mjs ingest` ou
l’outil MCP `pipeline_sqlite` (`action: "ingest"`). Le tracé interroge
ensuite `GET /api/pipeline/atlas/<id>/points?limit=50000`, qui répond
`storage: "sqlite"` et lit les lignes indexées ; la réponse retombe sur le
snapshot JSON si la base manque ou si le comptage matérialisé ne correspond pas
eau comptage publié. Détail et schéma : `docs/ATLAS-SQL.md`.

## Routes et outils

| Geste | Route | Outil MCP |
| --- | --- | --- |
| Catalogue des couches | `GET /api/pipeline/atlas` | `pipeline_atlas` (`catalog`) |
| Analyse par pays | `GET /api/pipeline/atlas` | `pipeline_atlas` (`countries`) |
| État d'une couche | `GET /api/pipeline/atlas/<id>/status` | `pipeline_atlas` (`status`) |
| Points d'une couche | `GET /api/pipeline/atlas/<id>/points` | `pipeline_atlas` (`points`) |
| Mesure d'un portail | `GET /api/pipeline/atlas/discover?portal=…` | `pipeline_atlas` (`discover`) |
| État SQLite | `GET /api/pipeline/atlas/sql/status` | `pipeline_sqlite` (`status`) |
| Matérialiser l'atlas | `node scripts/atlas-sql.mjs ingest` | `pipeline_sqlite` (`ingest`) |
| Points depuis SQLite | `GET /api/pipeline/atlas/<id>/points?limit=50000` | `pipeline_sqlite` (`query`) |

## Ce qui reste ouvert

- **Israël** : les ressources GeoJSON CKAN répondent HTTP 403 (protection du
  portail) ; les entreprises israéliennes sont toutefois présentes dans le
  carnet Business Intelligence, jamais via des points atlas inventés.
- **Chili, Pakistan, São Paulo, Tago RS, Dados RS** : aucun GeoJSON CKAN
  lisible lors de la mesure ; leurs jeux restent inventoriés. Le Chili est
  couvert pour les entreprises par StarNet, pas par une couche CKAN.
- **Argentine** : la couche REFEGLO est nationale ; les provinces sont
  publiées à leur centroïde (`ar-provinces`), tandis que les terminales SUBE
  restent rejetées (géométries toutes proches de 0,0).
- **Brésil** : une seule zone publiée (Belo Horizonte) ; les portails
  municipaux de Rio, Recife, Natal, Porto Alegre et Brasília étaient
  injoignables à l'inventaire.
- **Troisième vague** : les 43 ressources ponctuelles de la découverte sont
  toutes publiées. Les surfaces sont ramenées à un centroïde et les tracés
  linéaires à leur milieu, signalés comme estimés ; seules les géométries
  absentes ne sont pas plaçables.
- **Entreprises** : le carnet Business Intelligence est la seule lecture.
  L'ancien indicateur atlas `companies` (Calderdale + quatorze sources pays,
  51 971 points) a été retiré pour ne pas afficher deux fois les mêmes
  établissements. Chaque fiche du carnet garde sa source et sa licence.
- **France (StarNet)** : les fiches sans coordonnée restent hors carte ; le
  carnet les conserve pour l'enrichissement.
- **Projections non EPSG:4326** : une ressource en coordonnées projetées est
  rejetée avec ce motif plutôt que reprojetée à l'aveugle.
