"""ATLAS | Python 3.10+. python3 scripts/atlas/italy.py --istat 015146 --tile 120221323 --out /tmp/milano
GeoJSON, WGS84. One municipality and one independent footprint tile per call.
Parcel coverage excludes Trento/Bolzano. Addresses currently Milan only.
No inferred links, synthetic coordinates or property ownership.
"""
import argparse, csv, gzip, json, pathlib, subprocess, zipfile
from urllib.parse import urlparse

def acquire(url, path):
    if not path.exists():
        tmp = path.with_suffix('.partial')
        subprocess.run(['curl','--fail','--silent','--show-error','--location','--proto','=https','--max-time','300','-o',str(tmp),url], check=True)
        tmp.replace(path)
    return path

def valid(c):
    if not isinstance(c,list) or not c: return False
    if isinstance(c[0],list): return all(valid(v) for v in c)
    return len(c)>=2 and all(isinstance(v,(int,float)) for v in c[:2]) and 5<c[0]<20 and 34<c[1]<49

def export(root, name, rows, source, credit, kinds):
    path = root/(name+'.geojson')
    tmp = path.with_suffix('.tmp')
    accepted = rejected = 0
    with tmp.open('w',encoding='utf8') as out:
        out.write('{"type":"FeatureCollection","features":[')
        for row in rows:
            geom = row.get('geometry') or {}
            if geom.get('type') not in kinds or not valid(geom.get('coordinates')):
                rejected += 1
                continue
            if accepted: out.write(',\n')
            json.dump(row,out,ensure_ascii=False,separators=(',',':'),allow_nan=False)
            accepted += 1
        out.write('],"atlas":'+json.dumps(dict(source=source, attribution=credit, count=accepted, rejected=rejected))+'}')
    if not accepted: raise ValueError(name+' empty')
    tmp.replace(path)
    print(name,accepted,'rejected',rejected,flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--istat',default='015146')
    p.add_argument('--tile',default='120221323')
    p.add_argument('--out',type=pathlib.Path,required=True)
    a=p.parse_args()
    if not (a.istat.isdigit() and len(a.istat)==6 and len(a.tile)==9 and set(a.tile)<=set('0123')): p.error('Expected 6-digit ISTAT and level 9 quadkey')
    root=a.out
    root.mkdir(parents=True,exist_ok=True)
    polygons={'Polygon','MultiPolygon'}
    if a.istat=='015146':
        catalog='https://dati.comune.milano.it/api/3/action/package_search?q=civici'
        datasets=json.loads(acquire(catalog,root/'catalog').read_bytes())['result']['results']
        ds=next(d for d in datasets if d['name']=='ds634-numeri-civici-coordinate')
        url=next(r['url'] for r in ds['resources'] if r['format']=='GeoJSON')
        if urlparse(url).hostname!='dati.comune.milano.it' or ds['license_id']!='cc-by': raise ValueError('Milan metadata changed')
        with zipfile.ZipFile(acquire(url,root/'mil.zip')) as z:
            member=next(i for i in z.namelist() if i.lower().endswith(('.geojson','.json')))
            with z.open(member) as stream:
                export(root,'addresses-015146',json.load(stream)['features'],url,'Comune di Milano DS634 CC BY',{'Point'})
    url=f'https://cruscotto-italia.dati.gov.it/data/catasto_full/{a.istat}_ple.geojson.gz'
    with gzip.open(acquire(url,root/(a.istat+'.gz'))) as stream:
        export(root,'parcels-'+a.istat,json.load(stream)['features'],url,'Agenzia delle Entrate via Cruscotto Italia CC BY 4.0',polygons)
    index='https://bfppub.blob.core.windows.net/%24web/2026-11-12/dataset-links.csv'
    with acquire(index,root/'links').open() as table:
        url=next(r['Url'] for r in csv.DictReader(table) if r['Location']=='Italy' and r['QuadKey']==a.tile)
    if urlparse(url).hostname!='bfppub.z5.web.core.windows.net': raise ValueError('Unexpected host')
    with gzip.open(acquire(url,root/(a.tile+'.gz'))) as stream:
        export(root,'buildings-'+a.tile,(json.loads(line) for line in stream),url,'Microsoft Global ML Building Footprints CDLA Permissive 2.0 (model estimates)',polygons)

if __name__=='__main__': main()
