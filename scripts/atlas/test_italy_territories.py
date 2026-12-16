"""Run after both imports with python scripts/atlas/test_italy_territories.py."""
import hashlib
import json
from pathlib import Path


def check(root):
    manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
    assert manifest['date'] == '2026-01-01'
    ids = {}
    totals = {'regions': 0, 'provinces': 0, 'municipalities': 0}
    for shard in manifest['layers']:
        data = (root / shard['file']).read_bytes()
        assert hashlib.sha256(data).hexdigest() == shard['sha256']
        layer = json.loads(data)
        assert layer['type'] == 'FeatureCollection'
        assert len(layer['features']) == shard['count']
        totals[shard['level']] += shard['count']
        for feature in layer['features']:
            key = feature['id']
            assert key not in ids
            assert feature['geometry']['type'] in ('Polygon', 'MultiPolygon')
            assert feature['geometry']['coordinates']
            ids[key] = feature['properties']['name']
    assert totals == {'regions': 20, 'provinces': 110, 'municipalities': 7896}
    assert ids['IT:municipalities:058091'] == 'Roma'
    return ids


def test_equivalence():
    root = Path('public/data/it/istat')
    assert check(root / 'detail') == check(root / 'overview')


if __name__ == '__main__':
    test_equivalence()
    print('ISTAT 2026 OK')
