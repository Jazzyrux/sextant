"""Enrich WGS84 GeoJSON, JSONL or CSV using ISTAT 2026 administrative boundaries.

From repository root after italy_territories.py:
python scripts/atlas/join_italy.py --out joined fuel.geojson stops.geojson
CSV and JSONL input must have lon,lat (or longitude,latitude) and produce JSONL.
A polygon uses a representative interior point, not a cadastral determination.
No guessing on boundaries, overlaps, malformed data or points outside Italy.
"""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import shapely as geo


def load(root):
    meta = json.loads((root / 'manifest.json').read_bytes())
    if meta['date'] != '2026-01-01' or meta['variant'] != 'detail':
        raise ValueError('Expected ISTAT detailed 2026 polygons')
    polygons, codes = [], []
    for entry in meta['layers']:
        if entry['level'] != 'municipalities':
            continue
        raw = (root / entry['file']).read_bytes()
        if hashlib.sha256(raw).hexdigest() != entry['sha256']:
            raise ValueError(entry['file'])
        for row in json.loads(raw)['features']:
            p = row['properties']
            codes.append((p['PRO_COM_T'], str(p['COD_UTS']).zfill(3),
                          str(p['COD_REG']).zfill(2), p['COMUNE']))
            polygons.append(geo.geometry.shape(row['geometry']))
    if len(set(c[0] for c in codes)) != 7896:
        raise ValueError('Incomplete municipality index')
    geo.prepare(polygons)
    return geo.STRtree(polygons), codes


def enrich(records, index, features):
    tree, codes = index
    stats = Counter()
    for row in records:
        if features:
            if row.get('properties') is None:
                row['properties'] = {}
            props = row['properties']
        else:
            props = row
        values = (None,) * 4
        method = 'point'
        try:
            if features:
                point = geo.geometry.shape(row['geometry'] or {})
                if point.geom_type != 'Point':
                    point = point.representative_point()
                    method = 'point_on_surface'
            else:
                point = geo.Point(float(row.get('lon', row.get('longitude'))),
                                  float(row.get('lat', row.get('latitude'))))
            if point.is_empty or not (-180 <= point.x <= 180 and -90 <= point.y <= 90):
                raise ValueError()
            matches = [k for k in tree.query(point) if tree.geometries[k].covers(point)]
            if not matches:
                status = 'outside'
            elif len(matches) != 1 or not tree.geometries[matches[0]].contains(point):
                status = 'ambiguous'
            else:
                status = 'matched'
                values = codes[matches[0]]
        except (AttributeError, KeyError, TypeError, ValueError, IndexError, geo.errors.GEOSException):
            status = 'invalid'
        if 'it_comune' in props and 'it_source_comune' not in props:
            props['it_source_comune'] = props['it_comune']
        props.update(zip(('it_comune', 'it_uts', 'it_regione', 'it_nome'), values))
        props.update(it_status=status, it_method=method, it_istat_date='2026-01-01')
        stats[status] += 1
    return dict(stats)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path('public/data/it/istat/detail'))
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('inputs', type=Path, nargs='+')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    index = load(args.root)
    used = set()
    for path in args.inputs:
        features = path.suffix in ('.geojson', '.json')
        dest = args.out / (path.name if features else path.stem+'.jsonl')
        if dest in used or dest.resolve() in [p.resolve() for p in args.inputs]:
            raise ValueError('Output collision')
        used.add(dest)
        with path.open(encoding='utf-8-sig', newline='') as f:
            if features:
                document = json.load(f)
                rows = document['features']
            elif path.suffix == '.csv':
                rows = list(csv.DictReader(f))
            elif path.suffix == '.jsonl':
                rows = [json.loads(line) for line in f if line.strip()]
            else:
                raise ValueError('Unknown file type')
        stats = enrich(rows, index, features)
        with dest.open('w', encoding='utf-8') as f:
            if features:
                json.dump(document, f, ensure_ascii=False, separators=(',', ':'))
            else:
                for row in rows:
                    f.write(json.dumps(row, ensure_ascii=False)+'\n')
        print(json.dumps(dict(source=path.name, count=len(rows), stats=stats)), flush=True)


if __name__ == '__main__':
    main()
