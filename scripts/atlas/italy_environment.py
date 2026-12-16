"""ARPA Lombardia CC0. Run before join_italy.py on lombardia.geojson.
Keeps active inventory even when no recent VA reading exists in the sample.
Timestamps are local as published, operators are not interchangeable.
"""
import argparse
import json
import math
import subprocess
from pathlib import Path

FEEDS = [('air', 'ib47-atvt', 'nicp-bhqi'), ('meteo', 'nf78-nj6b', '647i-nhxk')]


def fetch(dataset, query):
    url = f'https://www.dati.lombardia.it/resource/{dataset}.json?{query}'
    raw = subprocess.check_output(['curl', '-fsSL', '--retry', '2', '--max-time', '60', url])
    rows = json.loads(raw)
    if not isinstance(rows, list) or not rows:
        raise ValueError(dataset)
    return rows


def collect(kind, inventory, feed):
    stations = fetch(inventory, '%24limit=50000')
    if len(stations) >= 50000:
        raise ValueError('Inventory reached the page limit')
    readings = fetch(feed, '%24limit=10000&%24where=stato%3D%27VA%27&%24order=data%20DESC%2Cidsensore')
    latest = {}
    for r in readings:
        if r.get('stato') != 'VA' or not r.get('valore'):
            continue
        value = float(r['valore'])
        if not math.isfinite(value) or value == -9999:
            continue
        by_operator = latest.setdefault(r['idsensore'], {})
        op = r.get('idoperatore', 'unknown')
        if op not in by_operator or r['data'] > by_operator[op]['time']:
            by_operator[op] = {'time': r['data'], 'value': value}
    for row in stations:
        if row.get('storico') != 'N':
            continue
        lon, lat = float(row['lng']), float(row['lat'])
        if not (5 < lon < 20 and 35 < lat < 48):
            raise ValueError(row['idsensore'])
        sid = row['idsensore']
        props = {k: v for k, v in row.items() if not k.startswith(':') and k != 'location'}
        props.update(inventory=inventory, feed=feed, source='ARPA Lombardia', license='CC0-1.0',
                     recent_va_by_operator=latest.get(sid, {}))
        yield {'type': 'Feature', 'id': f'it-arpa-{kind}-{sid}', 'properties': props,
               'geometry': {'type': 'Point', 'coordinates': [lon, lat]}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=Path('data/italy'))
    directory = parser.parse_args().out
    directory.mkdir(exist_ok=True, parents=True)
    features = [row for args in FEEDS for row in collect(*args)]
    if not features or len(features) != len({row['id'] for row in features}):
        raise ValueError('Missing or duplicate sensor identifiers')
    snapshot = {'type': 'FeatureCollection', 'features': features}
    path = directory / 'lombardia.geojson'
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(snapshot, ensure_ascii=False, allow_nan=False), encoding='utf-8')
    tmp.replace(path)
    matches = sum(bool(row['properties']['recent_va_by_operator']) for row in features)
    print(path, len(features), 'active sensors,', matches, 'with sampled VA readings')


if __name__ == '__main__':
    main()
