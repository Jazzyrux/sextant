#!/usr/bin/env python3
"""Import Italie. python3 scripts/it-mobilite.py [--offline] [--cache .gev/it] [--out public/data/it-mobilite]
Les GeoJSON sont lisibles par normalizeGeoJson de src/live/adapters.mjs.
Aucune redistribution automatique. Vérifier les conditions du MIMIT avant publication.
Mobility Database, métadonnées. GTFS limités aux flux CC BY 4.0.
"""
import argparse, csv, hashlib, io, json, re, zipfile
from pathlib import Path
from urllib.request import urlopen
from collections import Counter, defaultdict

MIMIT = 'https://www.mimit.gov.it/images/exportCSV/'
MDB = 'https://files.mobilitydatabase.org/'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--cache', type=Path, default=Path('.gev/it'))
parser.add_argument('--out', type=Path, default=Path('public/data/it-mobilite'))
parser.add_argument('--offline', action='store_true')
args = parser.parse_args()
for d in (args.cache, args.out):
    d.mkdir(exist_ok=True, parents=True)
sources = {}
counts = Counter()
files = {}

def download(name, url):
    dst = args.cache / name
    if not args.offline:
        with urlopen(url, timeout=90) as response:
            data = response.read(32 * 1024 * 1024)
        if not data or len(data) >= 32 * 1024 * 1024:
            raise ValueError(name)
        tmp = dst.with_suffix('.partial')
        tmp.write_bytes(data)
        tmp.replace(dst)
    data = dst.read_bytes()
    sources[name] = dict(url=url, sha256=hashlib.sha256(data).hexdigest())
    return data

def write(name, obj):
    path = args.out / name
    tmp = path.with_suffix('.partial')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False), encoding='utf8')
    tmp.replace(path)

def point(key, lon, lat, **props):
    try:
        lon, lat = float(lon.replace(',', '.')), float(lat.replace(',', '.'))
    except (AttributeError, ValueError):
        return None
    if 6 <= lon <= 19 and 35 <= lat <= 48:
        return dict(type='Feature', id=key, geometry=dict(type='Point', coordinates=[lon, lat]), properties=props)

def layer(name, points):
    if not points or len({p['id'] for p in points}) != len(points):
        raise ValueError(name)
    write(name + '.geojson', dict(type='FeatureCollection', features=points))
    files[name] = len(points)

def mimit(name):
    name += '.csv'
    buf = io.StringIO(download(name, MIMIT + name).decode('utf-8-sig'))
    date = buf.readline().strip().split()[-1]
    if not re.fullmatch(r'\d{4}-\d\d-\d\d', date):
        raise ValueError('date MIMIT')
    return date, csv.DictReader(buf, delimiter='|', quoting=csv.QUOTE_NONE)

date, stations = mimit('anagrafica_impianti_attivi')
other, prices = mimit('prezzo_alle_8')
if date != other:
    raise ValueError('MIMIT extracts differ')
by_id = defaultdict(list)
for r in prices:
    counts['prices_read'] += 1
    try:
        price = float(r['prezzo'].replace(',', '.'))
        if not 0 < price < 100 or r['isSelf'] not in ('0','1'):
            raise ValueError()
    except (ValueError, AttributeError):
        counts['prices_invalid'] += 1
        continue
    by_id[r['idImpianto']].append(dict(fuel=r['descCarburante'], EUR=price, self_service=r['isSelf']=='1', reported_local=r['dtComu']))
features = []
for r in stations:
    counts['stations_read'] += 1
    if None in r:
        # Un séparateur littéral peut se trouver dans le nom de la station.
        fields = list(stations.fieldnames)
        values = [r[key] for key in fields] + r[None]
        r = dict(zip(fields, values[:4] + ['|'.join(values[4:-5])] + values[-5:]))
        counts['stations_repaired'] += 1
    sid = r['idImpianto']
    offers = by_id.get(sid, [])
    p = point('it:mimit:'+sid, r['Longitudine'], r['Latitudine'], brand=r['Bandiera'], category=r['Tipo Impianto'],
              address=r['Indirizzo'].strip(), municipality=r['Comune'], province=r['Provincia'], offers=offers, extract=date, source='MIMIT')
    if p:
        features.append(p)
        counts['prices_joined'] += len(offers)
    else:
        counts['stations_outside_bbox_or_invalid'] += 1
layer('fuel', features)
catalogue, stops = [], []
raw = download('feeds.csv', MDB + 'feeds_v2.csv')
for r in csv.DictReader(io.StringIO(raw.decode('utf-8-sig'))):
    if r['location.country_code'] != 'IT' or r['status'] != 'active':
        continue
    counts[r['data_type']] += 1
    catalogue.append({k:r[k] for k in ('id','provider','data_type','entity_type','urls.license','location.municipality','location.subdivision_name')})
    code = r['id']
    if r['data_type'] != 'gtfs' or not re.fullmatch('mdb-[0-9]+', code) or not r['urls.license'].startswith('https://creativecommons.org/licenses/by/4.0/'):
        continue
    payload = download(code+'.zip', MDB+code+'/latest.zip')
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        if archive.getinfo('stops.txt').file_size > 32*1024*1024:
            raise ValueError(code)
        with archive.open('stops.txt') as stream:
            for row in csv.DictReader(io.TextIOWrapper(stream, encoding='utf-8-sig')):
                p = point('it:'+code+':'+row['stop_id'], row['stop_lon'], row['stop_lat'], name=row['stop_name'],
                          source=code, provider=r['provider'], license=r['urls.license'], location_type=row.get('location_type') or '0',
                          parent=row.get('parent_station'), wheelchair=row.get('wheelchair_boarding'))
                if p:
                    stops.append(p)
                else:
                    counts['stops_invalid'] += 1
layer('stops', stops)
write('catalogue.json', catalogue)
report = dict(extract_mimit=date, counts=counts, layers=files, sources=sources)
write('manifest.json', report)
print(json.dumps(report, ensure_ascii=False))
