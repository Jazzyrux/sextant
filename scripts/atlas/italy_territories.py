"""ATLAS · Italy administrative layers. From repo root, run
python -m pip install pyshp==3.2.0 pyproj==3.8.0 shapely==2.2.0
python scripts/atlas/italy_territories.py [--overview] [--archive LOCAL.zip]
Outputs public/data/it/istat/{detail,overview}/manifest.json + GeoJSON layers.
Join municipalities by properties.PRO_COM_T (string), not by postal code.
"""
import argparse, hashlib, json, tempfile, urllib.request, zipfile
from pathlib import Path
import shapefile, shapely
from pyproj import Transformer

def require(ok, msg):
    if not ok:
        raise ValueError(msg)

def run():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive',type=Path)
    parser.add_argument('--overview',action='store_true')
    parser.add_argument('--out',type=Path,default=Path('public/data/it/istat'))
    args=parser.parse_args()
    suffix='_g' if args.overview else ''
    variant='overview' if suffix else 'detail'
    path='generalizzati' if suffix else 'non_generalizzati'
    sha='b011a590656c3a3ebc297fba80726a376aa843b6f164641cf6a4a990021a81d6' if suffix else 'a9075f8d839dcb2b409099703da7bdd37cc214f8967fa7372b32305875ad046f'
    url=f'https://www.istat.it/storage/cartografia/confini_amministrativi/{path}/2026/Limiti01012026{suffix}.zip'
    out=args.out/variant
    out.mkdir(parents=True,exist_ok=True)
    report=dict(source=url,attribution='Istat, Confini delle unità amministrative a fini statistici',date='2026-01-01',sha256=sha,variant=variant,layers=[])
    with tempfile.TemporaryDirectory() as root:
        root=Path(root)
        archive=args.archive or root/'istat.zip'
        if not args.archive:
            with urllib.request.urlopen(url,timeout=120) as r:
                archive.write_bytes(r.read())
        require(hashlib.sha256(archive.read_bytes()).hexdigest()==sha,'Unexpected ISTAT version')
        with zipfile.ZipFile(archive) as z:
            z.extractall(root)
        regions=set()
        provinces={}
        for prefix,level,key,label,count in [('Reg','regions','COD_REG','DEN_REG',20),('ProvCM','provinces','COD_UTS','DEN_UTS',110),('Com','municipalities','PRO_COM_T','COMUNE',7896)]:
            name=prefix+'01012026'+suffix
            file=root/name/(name+'_WGS84.shp')
            transform=Transformer.from_crs(file.with_suffix('.prj').read_text(),'EPSG:4326',always_xy=True)
            ids=set()
            chunks={}
            with shapefile.Reader(str(file)) as src:
                for row in src.iterShapeRecords():
                    p=row.record.as_dict()
                    code=str(p[key]).zfill({'Reg':2,'ProvCM':3,'Com':6}[prefix])
                    require(code not in ids and code.isdigit() and p[label],code)
                    ids.add(code)
                    reg=p['COD_REG']
                    if prefix=='Reg':
                        regions.add(reg)
                    require(reg in regions,code)
                    if prefix=='ProvCM':
                        provinces[p['COD_UTS']]=reg
                    if prefix=='Com':
                        require(provinces.get(p['COD_UTS'])==reg and len(code)==6,code)
                    shape=shapely.geometry.shape(row.shape.__geo_interface__)
                    geom=shapely.transform(shape,transform.transform,interleaved=False)
                    x,y,X,Y=geom.bounds
                    require(5<x<X<20 and 35<y<Y<48 and geom.geom_type in ('Polygon','MultiPolygon'),code)
                    p.update(code=code,name=p[label],country='IT',vintage=report['date'])
                    feature=dict(type='Feature',id=f'IT:{level}:{code}',properties=p)
                    line=json.dumps(feature,ensure_ascii=False)[:-1]+',"geometry":'+shapely.to_geojson(geom)+'}'
                    shard=f'{level}-{reg:02}' if prefix=='Com' else level
                    chunks.setdefault(shard,[]).append(line)
            require(len(ids)==count,level)
            for shard,rows in sorted(chunks.items()):
                data=('{"type":"FeatureCollection","features":['+','.join(rows)+']}').encode()
                file=out/(shard+'.geojson')
                file.write_bytes(data)
                report['layers'].append(dict(file=file.name,level=level,count=len(rows),sha256=hashlib.sha256(data).hexdigest()))
            print(level,len(ids),flush=True)
        (out/'manifest.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')

if __name__=='__main__':
    run()
