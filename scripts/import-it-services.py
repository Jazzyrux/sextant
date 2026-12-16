"""Python 3 + Node 24. Imports Italian public establishment snapshots, IODL 2.0.
Sources: Ministero della Salute and Ministero dell'Istruzione e del Merito.
No tax identifiers, contact details or inferred geocodes. School codes refer
to school units, not distinct buildings. No deletion of previous vintages.
"""
from pathlib import Path
import csv, json, subprocess, urllib.request, argparse, datetime, hashlib
root=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser()
p.add_argument('--cache',type=Path,default=root/'.gev/it-services')
p.add_argument('--db',default='.gev/census.sqlite')
p.add_argument('--only',nargs='+',choices=['it-farmacie','it-parafarmacie','it-scuole'])
args=p.parse_args()
args.cache.mkdir(parents=True,exist_ok=True)
base='https://www.dati.salute.gov.it/sites/default/files/opendata/'
feeds=[
 ('it-farmacie',base+'FRM_FARMA_5_20261216.csv','cod_farmacia','descrizione_farmacia','Farmacia'),
 ('it-parafarmacie',base+'FRM_PFARMA_7_20261216.csv','codice_identificativo_sito','sito_logistico','Parafarmacia'),
 ('it-scuole','https://dati.istruzione.it/opendata/opendata/catalogo/elements1/SCUANAGRAFESTAT20262720260901.csv','CODICESCUOLA','DENOMINAZIONESCUOLA','Scuola statale')]
manifest=[]
def date(s):
 return datetime.datetime.strptime(s,'%d/%m/%Y').date().isoformat()
for source,url,key,label,industry in feeds:
 if args.only and source not in args.only:continue
 path=args.cache/url.split('/')[-1]
 if not path.exists():
  with urllib.request.urlopen(url,timeout=90) as r:
   raw=r.read()
   if key.encode() not in raw[:1024]:raise ValueError('Unexpected header '+url)
   path.write_bytes(raw)
 school=source=='it-scuole'
 asof='2026-09-01' if school else '2026-12-16'
 rows={}
 historic=duplicates=invalid=total=0
 with path.open(encoding='utf-8-sig',newline='') as f:
  for r in csv.DictReader(f,delimiter=',' if school else ';'):
   total+=1
   if None in r or not r[key].strip() or not r[label].strip():
    invalid+=1
    continue
   if school:
    if r['ANNOSCOLASTICO']!='202627':raise ValueError('Unexpected year')
    start=asof
   else:
    start=date(r['data_inizio_validita'])
    end=r['data_fine_validita']
    if start>asof or (end!='-' and date(end)<asof):
     historic+=1
     continue
   sid=r[key].strip()
   if sid in rows:
    duplicates+=1
    if rows[sid][0]>=start:continue
   obj=dict(id=source+':'+sid,source=source,sourceId=sid,country='IT',name=r[label].strip(),registryUrl=url,
    registry='MIM' if school else 'Ministero della Salute',industry=industry,sector='education' if school else 'health',
    region=r['REGIONE' if school else 'regione'],city=r['DESCRIZIONECOMUNE' if school else 'comune'],
    postalCode=r['CAPSCUOLA' if school else 'cap'],address=r['INDIRIZZOSCUOLA' if school else 'indirizzo'],
    description=industry+' · IODL 2.0 · '+asof+' · '+(r['DESCRIZIONETIPOLOGIAGRADOISTRUZIONESCUOLA'] if school else 'ISTAT '+(r.get('cod_comune') or r['codice_comune'])))
   if not school:
    try:
     y,x=[float(r[k].replace(',','.')) for k in ('latitudine','longitudine')]
     if 35.4<=y<=47.2 and 6.6<=x<=18.6:obj.update(lat=y,lon=x)
    except ValueError:pass
   rows[sid]=(start,obj)
 if not rows:raise ValueError('No records '+source)
 data=[v for _,v in rows.values()]
 js="""
 import {openBusinessStore} from './services/starnet/agents/store.js'
 import {readFileSync} from 'node:fs'
 const rows=JSON.parse(readFileSync(0,'utf8'))
 const store=openBusinessStore({file:process.argv[1]})
 try{if(store.upsertMany(rows)!==rows.length)throw Error('Incomplete write')}finally{store.close()}
 """
 subprocess.run(['node','--input-type=module','-e',js,str(Path(args.db).resolve())],input=json.dumps(data).encode(),cwd=root,check=True)
 manifest.append(dict(id=source,url=url,unit=industry,observedAt=asof,license='IODL 2.0',sha256=hashlib.sha256(path.read_bytes()).hexdigest(),count=len(data),rows=total,duplicates=duplicates,historicalOrFuture=historic,invalid=invalid,located=sum('lat' in x for x in data)))
print(json.dumps(dict(sources=manifest),indent=2))
