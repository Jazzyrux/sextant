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
    data=read(P('/tmp/atlas1')) if offline else json.loads(run('node','scripts/it-catalogues.mjs','--pages='+str(facts['pages']),'--start='+str(db['ckan'])))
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
    batch=codes[db['cursor']%len(codes):][:10-facts['quota']]
    db['cursor']=(db['cursor']+len(batch))%len(codes)
    retry=db.setdefault('retry',[])
    batch=list(dict.fromkeys(batch+facts['retry']))
    for k in facts['retry']:retry.remove(k)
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
# Cooperative agents. Capabilities are local and fixed; remote metadata is never executed.
import sqlite3,math,re,random,time,importlib
from collections import defaultdict
names=["Veille","Recensement","Collecte","Enrichissement","Juridictions","Connecteurs","Sources","Macro","Contrôle","Veille sources","Revue licence","Constructeur connecteur","Controle qualite","Archiviste","Forgeron","Mécanicien","Programmeur","Bâtisseur","Vérificateur","Cartographe","Dresseur","Sentinelle","Greffier","NOVA","ULTRON","JARVIS","FORGE"]
memory=db.setdefault('agents',{})
ledger=report['agents']={}
tasks={}
facts={}
def agent(i,*needs):
    def register(fn):
        tasks[i]=(needs,fn)
        return fn
    return register
def tick(i,phase,text):
    if token:
        time.sleep(1.2)
        try:event('agent '+str(i)+' '+phase+' '+text[:94])
        except Exception as e:print('Telemetry unavailable',type(e).__name__)
def dispatch():
    todo=set(tasks)
    while todo:
        ready=[i for i in todo if all(d in ledger for d in tasks[i][0])]
        if not ready:raise RuntimeError('circular dependency')
        i=max(ready,key=lambda j:(int(str(j) in facts.get('failed',[])),sum(j in tasks[t][0] for t in todo),-j))
        todo.remove(i)
        needs,work=tasks[i]
        state_i=memory.setdefault(str(i),dict(runs=0,failures=0))
        failed=[d for d in needs if ledger[d]['state']!='ok']
        if failed:
            outcome='blocked';note='Attente de '+', '.join(names[d] for d in failed)
        else:
            tick(i,'start',names[i])
            try:
                note=work()
                if not note:raise ValueError('no evidence')
                outcome='ok'
                state_i['runs']+=1;state_i['failures']=0
            except Exception as e:
                outcome='error';note=type(e).__name__;state_i['failures']+=1
                print('Agent error',i,names[i],str(e)[:180],flush=True)
        ledger[i]=dict(name=names[i],state=outcome,note=note,runs=state_i['runs'],at=int(time.time()))
        tick(i,outcome,note)
        print(i,names[i],outcome,note,flush=True)
        write(file,db)
def do(k,f):
    event(k+' start')
    team(k,f)
    if k in report['errors']:
        event(k+' error')
        raise RuntimeError(k)
    v=report['results'][k]
    event(k+' ok '+json.dumps(v if k=='entreprises' else {
        'catalogues':lambda:[v['processed'],v['added'],v['resources']],
        'territoires':lambda:v[:12],'mobilite':lambda:[v['stations_read'],v['prices_joined']],
        'adresses':lambda:len(v),'environnement':lambda:v,'integration':lambda:[v['batch'],v['located'],v['unmatched']]
    }[k](),separators=(',',':')))
    return v
@agent(23)
def nova():
    facts['backlog']=len(db.get('retry',[]))
    facts['goal']='résorber les échecs' if facts['backlog']>10 or db.get('skill',{}).get('focus')=='addresses' else 'étendre la couverture'
    return facts['goal']+' · '+str(facts['backlog'])+' reprises'
@agent(0,23)
def watch():
    facts['seen']=set(db['layers'])
    return str(len(facts['seen']))+' couches suivies · prochaine commune n° '+str(db['cursor']+1)
@agent(24,0)
def ultron():
    facts['quota']=min(facts['backlog'],(3 if db.get('successRate',1)<.5 else 4) if facts['goal'].startswith('résorber') else 1)
    return 'Priorité à '+str(facts['quota'])+' reprises puis communes inédites'
@agent(15,24)
def repair():
    q=db.setdefault('retry',[])
    q[:]=list(dict.fromkeys(k for k in q if any(n+'-'+k not in facts['seen'] for n in ('addresses','parcels'))))
    q.sort(key=lambda k:db.get('attempts',{}).get(k,0))
    return str(len(q))+' dossiers incomplets triés par tentatives'
@agent(17,15)
def builder():
    q=db['retry']
    facts['retry']=q[:facts['quota']]
    for k in facts['retry']:
        a=db.setdefault('attempts',{});a[k]=a.get(k,0)+1
    return 'Lot de '+str(10-facts['quota'])+' nouvelles communes · reprises '+(', '.join(facts['retry']) or 'aucune')
@agent(1,17)
def census():
    batch=do('adresses',addresses)
    return str(len(batch))+' communes traitées · '+str(len(db['retry']))+' en file'
@agent(2,24)
def collect():
    return str(sum(do('entreprises',services).values()))+' établissements importés'
@agent(4,23)
def laws():
    return 'Contours ISTAT vérifiés · '+do('territoires',territories)[:12]
@agent(25,23)
def jarvis():
    # Reward productive page sizes, explore alternatives (upper confidence bound).
    hist=db.setdefault('yieldStats',{})
    def score(p):
        n,y=hist.get(str(p),[0,0])
        return y/n+math.sqrt(2*math.log(db['runs']+2)/n) if n else float('inf')
    facts['pages']=max((2,3,1),key=score)
    return str(facts['pages'])+' pages CKAN choisies selon le rendement historique'
@agent(9,25)
def scout():
    v=do('catalogues',catalog)
    h=db['yieldStats'].setdefault(str(facts['pages']),[0,0])
    h[0]+=1;h[1]+=v['added']/max(v['processed'],1)
    facts['sets']=read(root/'catalogues.json')['datasets']
    return str(v['added'])+' nouveaux jeux · '+str(v['resources'])+' ressources'
@agent(6,9)
def sources():
    pubs=Counter(d.get('organization') or '?' for d in facts['sets'])
    db['publishers']=dict(pubs)
    return str(len(pubs))+' éditeurs · '+str(sum(pubs.values()))+' jeux indexés'
@agent(10,6)
def review():
    facts['licensed']=[d for d in facts['sets'] if re.search(r'\b(?:CC[ -]?BY[ -]?4\.0|CC0|IODL 2\.0)\b',d.get('license') or '',re.I)]
    return str(len(facts['licensed']))+' licences candidates · examen des autres différé'
@agent(11,10)
def recipes():
    options=Counter((r.get('format') or '').lower() for d in facts['licensed'] for r in d['resources'] if (r.get('url') or '').startswith('https://'))
    db['formats']=dict(options.most_common(20))
    return str(sum(options.values()))+' ressources HTTPS classées · '+str(len(options))+' formats'
@agent(5,2)
def connectors():
    con=sqlite3.connect('file:.gev/census.sqlite?mode=ro',uri=True)
    facts['con']=con
    fields={r[1] for r in con.execute('pragma table_info(companies)')}
    cols=['id','source','lat','lon','region','city']
    if not set(cols)<=fields:raise ValueError('schema')
    db['recipe']=cols
    return 'Projection SQLite validée · '+str(len(cols))+' champs'
@agent(16,5)
def program():
    # Compile a closed relational projection, never run generated source.
    query='select '+','.join(db['recipe'])+' from companies where country="IT" and lat is not null and lon is not null order by id'
    facts['points']=facts['con'].execute(query.replace('"IT"',"'IT'")).fetchall()
    if len(facts['points'])<2:raise ValueError('coordinates')
    db['projection']=query.replace('"IT"',"'IT'")
    return str(len(facts['points']))+' points extraits en lecture seule'
@agent(18,16)
def verify():
    rows=facts['points']
    for row in (rows[0],rows[-1]):
        if not (35<=row[2]<=48 and 6<=row[3]<=19):raise ValueError('bounds')
    if len({r[0] for r in rows})!=len(rows):raise ValueError('duplicate')
    return 'Deux témoins vérifiés · '+str(len(rows))+' identifiants distincts'
@agent(3,18)
def enrich():
    groups=defaultdict(list)
    for key,src,y,x,region,city in facts['points']:
        if src not in ('it-farmacie','it-parafarmacie'):continue
        groups[src[3:]].append(dict(type='Feature',id=key,geometry=dict(type='Point',coordinates=[x,y]),properties=dict(source=src,license='IODL 2.0')))
    if not groups:raise ValueError('no sites')
    for k,v in groups.items():write(tmp/(k+'.geojson'),dict(type='FeatureCollection',features=v))
    return str(sum(map(len,groups.values())))+' établissements transmis à la jointure ISTAT'
@agent(7,23)
def macro():
    v=do('mobilite',mobility)
    return str(v['prices_joined'])+' prix joints · '+str(v['stations_read'])+' stations'
@agent(26,23)
def forge():
    facts['failed']=[i for i,v in memory.items() if v.get('failures')]
    return str(len(facts['failed']))+' rôles à reprendre · priorité aux dépendances bloquées'
@agent(21,26)
def sentinel():
    for m in ('shapely','pyproj','shapefile'):importlib.import_module(m)
    return '3 modules chargés · '+str(do('environnement',environment))+' capteurs'
@agent(8,3)
def control():
    n=sum(x['count'] for x in db['services'])
    m=len(facts['points'])
    if m!=sum(x['located'] for x in db['services']):raise ValueError('coverage')
    return str(m)+' localisés sur '+str(n)+' fiches · '+str(n-m)+' sans point'
@agent(12,8,4,1,7,21,11)
def qa():
    v=do('integration',integrate)
    return str(v['located'])+' rattachés · '+str(v['unmatched'])+' hors limites'
@agent(19,12)
def graph():
    edges=Counter()
    for k in ('farmacie','parafarmacie'):
        path=tmp/'joined'/(k+'.geojson')
        if not path.exists():continue
        for f in read(path)['features']:
            p=f['properties']
            if p.get('it_comune'):edges[(k,p['it_comune'])]+=1
    write(out/'municipalities.json',[dict(source=k,municipality=c,count=n) for (k,c),n in edges.items()])
    return str(len(edges))+' liens activité–commune agrégés'
@agent(13,26,1,9)
def archive():
    db['gaps']=list(db.get('retry',[]))
    return str(len(db['gaps']))+' communes à compléter · '+str(len(db['catalogueIds']))+' jeux mémorisés'
@agent(14,13,11)
def skill():
    focus='addresses' if db['gaps'] else 'catalogues'
    db['skill']=dict(focus=focus,formats=list(db['formats'])[:3])
    (out/'SKILL.md').write_text('# Italia\nNext priority: '+focus+'\nFormats: '+str(db['skill']['formats']))
    return 'Consigne du prochain cycle · '+focus
@agent(20,13)
def train():
    samples=db.setdefault('examples',[])
    for code in report['results']['adresses']:
        samples.append([db.get('attempts',{}).get(code,0),int(code not in db['retry'])])
    del samples[:-500]
    if not samples:raise ValueError('empty')
    db['successRate']=sum(y for x,y in samples)/len(samples)
    return str(len(samples))+' observations · réussite '+str(round(100*db['successRate']))+' %'
@agent(22,*range(22))
def clerk():
    report['delta']=len(set(db['layers'])-facts['seen'])
    return str(report['delta'])+' couches supplémentaires · '+str(len(ledger))+' résultats consignés'

if tmp.exists() and any(tmp.iterdir()):raise SystemExit('Use a fresh checkout for each pass')
if token:live=publish("cycle")
dispatch()
if 'integration' not in report['results']:report['errors']['integration']='blocked'
if 'integration' in report['errors']:
    db.setdefault('retry',[]).extend(k for k in report['results'].get('adresses',[]) if k not in db['retry'])
db['runs']+=1
report.update(cycle=db['runs'],replay=offline,cursor=db['cursor'],retry=len(db.get('retry',[])))
write(out/'status.json',report)
write(file,db)
if report['errors'] or any(x['state']!='ok' for x in ledger.values()):
    event('cycle error','failure')
    sys.exit(1)
if token:
    release=publish('release',report=report,rows=read(out/'regional-summary.json'))
    event('20 regions validated','success',release)
    event('cycle published','success')
