"""National ANNCSU + INSPIRE batch. Python 3.10+, curl. See italy_wave.md."""
import argparse, datetime, gzip, hashlib, json, time
from pathlib import Path
from italy import acquire, valid

BASE = 'https://cruscotto-italia.dati.gov.it/data/'

def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''): h.update(block)
    return h.hexdigest()

def write(path, record):
    tmp=path.with_suffix('.new')
    tmp.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    tmp.replace(path)

def run(root, city, kind, refresh):
    code=city['i']
    points=kind=='addresses'
    file=code+'.json' if points else code+'_ple.geojson.gz'
    url=BASE+('anncsu_full/' if points else 'catasto_full/')+file
    src=root/'raw'/file
    dst=root/f'{kind}-{code}.geojson'
    log=dst.with_suffix('.receipt.json')
    if not refresh and dst.exists() and log.exists():
        old=json.loads(log.read_text())
        if old.get('status')=='ok' and old['sha256']==sha(dst): return old
    r=dict(it_comune=code,it_nome=city['n'],region=city['r'],layer=kind,url=url,
           date=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='failed',
           attribution='Agenzia delle Entrate + ISTAT / AgID ANNCSU' if points else 'Agenzia delle Entrate / AgID INSPIRE CC BY 4.0')
    try:
        if refresh: src.unlink(missing_ok=True)
        if not src.exists(): time.sleep(.35)
        acquire(url,src)
        r['raw_sha256']=sha(src)
        with (src.open('rb') if points else gzip.open(src)) as f: obj=json.load(f)
        if points:
            r.update(snapshot=obj.get('_snapshot_date'),declared=obj['kpi']['n_civici'],geocoded=obj['kpi']['n_civici_geo_ref'])
            rows=obj['punti']
        else:
            rows=obj['features']
        tmp=dst.with_suffix('.tmp')
        count=0
        with tmp.open('w',encoding='utf8') as out:
            out.write('{"type":"FeatureCollection","features":[')
            for row in rows:
                if points:
                    row={'type':'Feature','properties':row,'geometry':{'type':'Point','coordinates':[row.get('lon'),row.get('lat')]}}
                geom=row.get('geometry') or {}
                if geom.get('type') not in (['Point'] if points else ['Polygon','MultiPolygon']) or not valid(geom.get('coordinates')): continue
                row['properties'].update(it_comune=code,it_nome=city['n'])
                if count: out.write(',\n')
                out.write(json.dumps(row,ensure_ascii=False,separators=(',',':'),allow_nan=False))
                count+=1
            out.write(']}')
        r.update(count=count,rejected=len(rows)-count)
        if not count: raise ValueError('No valid geometry')
        tmp.replace(dst)
        r.update(status='ok',sha256=sha(dst),bytes=dst.stat().st_size)
    except Exception as exc:
        r['reason']=str(exc)[:300]
        if not r.get('count'): src.unlink(missing_ok=True)
    write(log,r)
    return r

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path,required=True)
    g=p.add_mutually_exclusive_group(required=True)
    g.add_argument('--all',action='store_true')
    g.add_argument('--codes',nargs='+')
    p.add_argument('--layers',nargs='+',choices=['addresses','parcels'],default=['addresses','parcels'])
    p.add_argument('--refresh',action='store_true')
    a=p.parse_args()
    (a.out/'raw').mkdir(parents=True,exist_ok=True)
    index=a.out/'raw'/'comuni-index.json'
    if a.refresh: index.unlink(missing_ok=True)
    cities=json.loads(acquire(BASE+'lookup/comuni-index.json',index).read_bytes())
    lookup={c['i']:c for c in cities if len(c['i'])==6 and c['i'].isascii() and c['i'].isdigit()}
    if set(a.codes or [])-lookup.keys(): p.error('Unknown ISTAT code')
    results=[]
    for code in dict.fromkeys(a.codes or sorted(lookup)):
        for layer in dict.fromkeys(a.layers):
            receipt=run(a.out,lookup[code],layer,a.refresh)
            results.append(receipt)
            print(code,layer,receipt['status'],receipt.get('count'),flush=True)
    write(a.out/'italy-wave.json',dict(index_sha256=sha(index),municipalities=len(lookup),results=results))
    if any(r['status']!='ok' for r in results): raise SystemExit(1)

if __name__=='__main__': main()
