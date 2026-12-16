"""Italy: bounded autonomous pass, durable aggregate checkpoints, never publish raw records."""
import json,sys,subprocess,shutil,datetime,os,hashlib
from pathlib import Path
import urllib.parse
from collections import Counter
from atlas.italy import acquire
BASE='https://cruscotto-italia.dati.gov.it/data/'
P=Path
root=P('public/data/it')
state=P('.gev/it-progress')
out=P('atlas-report')
tmp=P('.gev/it-batch')
for d in (root,state,out,tmp): d.mkdir(exist_ok=True,parents=True)
now=datetime.datetime.now(datetime.timezone.utc)
read=lambda p:json.loads(p.read_bytes())
def write(p,v):
    f=p.with_suffix('.tmp')
    f.write_text(json.dumps(v,ensure_ascii=False,allow_nan=False))
    f.replace(p)
file=state/'checkpoint.json'
db=read(file) if file.exists() else dict(cursor=0,ckan=0,layers={},runs=0)
report=dict(at=now.isoformat(),results={},errors={})
offline='--replay' in sys.argv
import urllib.request
token=os.environ.pop('ATLAS_DEPLOY_TOKEN','') if not offline else ''
rid=os.getenv('GITHUB_RUN_ID')
def post(path,body):
    req=urllib.request.Request('https://api.github.com/repos/Jazzyrux/sextant/deployments'+path,
        data=json.dumps(body,separators=(',',':')).encode(),headers={'Authorization':'Bearer '+token,'Content-Type':'application/json','User-Agent':'atlas-italia'})
    with urllib.request.urlopen(req,timeout=15) as res:return json.load(res)
def publish(kind,**data):
    payload=dict(version=1,run=rid,kind=kind,**data)
    d=post('',dict(ref=os.environ['GITHUB_SHA'],environment='atlas-it-data',auto_merge=False,required_contexts=[],production_environment=False,transient_environment=True,description='Italy '+kind,payload=payload))
    print('ATLAS',kind,d['id'],flush=True)
    return d['id']
def event(message,state='in_progress',target=None):
    if token:
        post('/%s/statuses'%(target or live),dict(state=state,auto_inactive=False,description=message[:138],log_url='https://github.com/Jazzyrux/sextant/actions/runs/'+rid))
def run(*args,timeout=420):
    return subprocess.run(list(map(str,args)),check=True,timeout=timeout,stdout=subprocess.PIPE).stdout
def team(key,fn):
    try:report['results'][key]=fn()
    except Exception as e:
        report['errors'][key]=type(e).__name__
        print('Failed',key,str(e)[:250],flush=True)
def territories():
    if not offline or not (root/'istat/detail/manifest.json').exists():
        run(sys.executable,'scripts/atlas/italy_territories.py')
    return read(root/'istat/detail/manifest.json')['sha256']
def catalog():
    data=read(P('/tmp/atlas1')) if offline else json.loads(run('node','scripts/it-catalogues.mjs','--pages=2','--start='+str(db['ckan'])))
    if not data['datasets'] or len(data['areas'])!=20:raise ValueError('catalogue')
    write(root/'catalogues.json',data)
    db['ckan']=data['next'] or 0
    seen=db.setdefault('catalogueIds',{})
    added=0
    for row in data['datasets']:
        key=hashlib.sha256(row['id'].encode()).hexdigest()[:32]
        if key not in seen:added+=1
        seen[key]=len(row['resources'])
    db['catalogue']={k:data[k] for k in ('areas','national','evidence')}
    return dict(uniqueSeen=len(seen),added=added,total=data['national'],processed=len(data['datasets']),resources=sum(len(x['resources']) for x in data['datasets']),next=db['ckan'])
def services():
    cache=P('/tmp/itbiz') if offline else P('.gev/it-services')
    cache.mkdir(exist_ok=True,parents=True)
    manifest=read(P('public/data/it-establishments.json'))
    verified=[]
    for src in manifest['sources']:
        path=cache/src['url'].split('/')[-1]
        if not offline:
            try:
                run('curl','--fail','--silent','--show-error','--location','--proto','=https','--retry','1','--max-time','50','--output',path,src['url'],timeout=110)
            except Exception:
                try:run('curl','-fsSL','--proto','=https','--tls-max','1.2','--max-time','50','--output',path,src['url'],timeout=55)
                except Exception:path.unlink(missing_ok=True)
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest()==src['sha256']:
            verified.append(src['id'])
        else:
            report.setdefault('pending',[]).append(src['id'])
    if not verified:raise ValueError('No verified enterprise feed')
    data=json.loads(run(sys.executable,'scripts/import-it-services.py','--cache',cache,'--only',*verified))
    if len(data['sources'])!=len(verified):raise ValueError('services')
    write(root/'services.json',data)
    db['services']=data['sources']
    return {x['id']:x['count'] for x in data['sources']}
def mobility():
    args=['--offline','--cache','/tmp/it-mob'] if offline else []
    run(sys.executable,'scripts/it-mobilite.py','--out',tmp,*args)
    return read(tmp/'manifest.json')['counts']
def environment():
    if offline:shutil.copy('/tmp/territ/enriched/lombardia.geojson',tmp/'lombardia.geojson')
    else:run(sys.executable,'scripts/atlas/italy_environment.py','--out',tmp)
    return len(read(tmp/'lombardia.geojson')['features'])
def addresses():
    if offline:
        for name in ('addresses','parcels'):
            shutil.copy('/tmp/itaddr/data/'+name+'-015146.geojson',tmp)
        return ['015146']
    cities=read(acquire(BASE+'lookup/comuni-index.json',tmp/'comuni.json'))
    codes=sorted({x['i'] for x in cities if len(x['i'])==6 and x['i'].isdigit()})
    if not codes:raise ValueError('municipalities')
    batch=codes[db['cursor']%len(codes):][:10]
    db['cursor']=(db['cursor']+len(batch))%len(codes)
    retry=db.setdefault('retry',[])
    if retry:batch=list(dict.fromkeys(batch+[retry.pop(0)]))
    try:run(sys.executable,'scripts/atlas/italy_wave.py','--out',tmp,'--codes',*batch,timeout=540)
    except subprocess.CalledProcessError:
        if not (tmp/'italy-wave.json').exists():raise
        failures=[(x['it_comune'],x['layer']) for x in read(tmp/'italy-wave.json')['results'] if x['status']!='ok']
        report.setdefault('pending',[]).extend(failures)
        if len(failures)==2*len(batch):raise
    finally:
        for code in batch:
            if any(not (tmp/(name+'-'+code+'.geojson')).exists() for name in ('addresses','parcels')) and code not in retry:retry.append(code)
    return batch
def integrate():
    paths=sorted(tmp.glob('*.geojson'))
    paths=[p for p in paths if p.stat().st_size>60]
    if not paths or 'territoires' in report['errors']:raise ValueError('No verified inputs')
    joined=tmp/'joined'
    run(sys.executable,'scripts/atlas/join_italy.py','--out',joined,*paths,timeout=900)
    changes={}
    for path in paths:
        linked=joined/path.name
        features=read(linked)['features']
        if not features:raise ValueError(path.name)
        counts=Counter(f['properties'].get('it_regione') for f in features)
        missing=counts.pop(None,0)
        if not counts or any(k not in {str(i).zfill(2) for i in range(1,21)} for k in counts):raise ValueError('region')
        changes[path.stem]=dict(at=report['at'],total=len(features),unmatched=missing,regions=counts)
        del features
    if 'fuel' in changes and 'stops' in changes:
        run(sys.executable,'scripts/it-mobilite-aggregate.py',joined)
    if not (root/'catalogues.json').exists() and 'catalogue' in db:write(root/'catalogues.json',db['catalogue'])
    if 'catalogue' not in db:raise ValueError('No observed catalogue')
    dest=root/'joined'
    dest.mkdir(exist_ok=True)
    for path in paths:
        shutil.copy(joined/path.name,dest/path.name)
    run('node','scripts/aggregate-italy.mjs',root,'detail')
    rows=read(root/'regional-summary.json')
    if len(rows)!=20:raise ValueError('regions')
    merged={**db['layers'],**changes}
    for row in rows:
        c=Counter()
        for k,v in merged.items():c[k.split('-')[0]]+=v['regions'].get(row['it_regione'],0)
        row['observed_layers']=dict(c)
    total=sum(v['total'] for v in merged.values())
    missing=sum(v['unmatched'] for v in merged.values())
    if total-missing!=sum(sum(x['observed_layers'].values()) for x in rows):raise ValueError('mass balance')
    report['joined']={k:[v['total'],v['unmatched'],len(v['regions'])] for k,v in changes.items()}
    write(out/'regional-summary.json',rows)
    write(out/'aggregation.json',read(root/'aggregation.json'))
    db['layers']=merged
    write(out/'coverage.json',dict(credits=['ISTAT','AgID ANNCSU','Agenzia delle Entrate INSPIRE CC BY 4.0','MIMIT','MobilityData','ARPA Lombardia','Ministero della Salute','Ministero Istruzione'],scope='Latest successful samples, no raw data. Publisher region is not dataset geography.',batches=len(merged)))
    return dict(batch=len(changes),layers=len(merged),total=total,located=total-missing,unmatched=missing)
if tmp.exists() and any(tmp.iterdir()):raise SystemExit('Use a fresh checkout for each pass')
if token:live=publish("cycle")
for k,f in [('territoires',territories),('catalogues',catalog),('entreprises',services),('mobilite',mobility),('environnement',environment),('adresses',addresses),('integration',integrate)]:
    event(k+' start')
    team(k,f)
    v=report['results'].get(k)
    if v is None:event(k+' error')
    else:
        if k=='mobilite':v=[v.get('stations_read'),v.get('prices_joined')]
        elif k=='catalogues':v=[v['processed'],v['added'],v['resources']]
        elif k=='adresses':v=len(v)
        elif k=='territoires':v=v[:12]
        elif k=='integration':v=[v['batch'],v['located'],v['unmatched']]
        event(k+' ok '+json.dumps(v,separators=(',',':')))
    print(k,report['results'].get(k),flush=True)
if 'integration' in report['errors']:
    db.setdefault('retry',[]).extend(k for k in report['results'].get('adresses',[]) if k not in db['retry'])
db['runs']+=1
report.update(cycle=db['runs'],replay=offline,cursor=db['cursor'],retry=len(db.get('retry',[])))
write(out/'status.json',report)
write(file,db)
if report['errors']:
    event('cycle error','failure')
    sys.exit(1)
if token:
    release=publish('release',report=report,rows=read(out/'regional-summary.json'))
    event('20 regions validated','success',release)
    event('cycle published','success')
