"""Aggregate ISTAT-linked MIMIT/GTFS records without counting stations as businesses.
python3 scripts/it-mobilite-aggregate.py [public/data/it/joined]
"""
import sys, json, statistics
from pathlib import Path
from collections import defaultdict
root = Path(sys.argv[1] if len(sys.argv)>1 else 'public/data/it/joined')
groups, seen, unresolved = {}, set(), []
for layer in ('fuel', 'stops'):
    data = json.loads((root/(layer+'.geojson')).read_text(encoding='utf8'))
    for f in data['features']:
        if f['id'] in seen:
            raise ValueError('Duplicate '+f['id'])
        seen.add(f['id'])
        p = f['properties']
        if p['it_status']!='matched':
            unresolved.append(f['id'])
            continue
        code = p['it_comune']
        row = groups.setdefault(code, dict(it_nome=p['it_nome'], it_uts=p['it_uts'], it_regione=p['it_regione'],
                                             stations=0, gtfs_locations=0, prices=defaultdict(list)))
        if layer=='stops':
            row['gtfs_locations']+=1
        else:
            row['stations']+=1
            for offer in p['offers']:
                key=offer['fuel']+(' / self' if offer['self_service'] else ' / served')
                row['prices'][key].append(offer['EUR'])
for row in groups.values():
    row['prices'] = {key:dict(n=len(values), min_eur=min(values), median_eur=round(statistics.median(values),4),
                              max_eur=max(values)) for key,values in row['prices'].items()}
report = dict(sources=['MIMIT','MobilityData GTFS'], unresolved=unresolved, municipalities=groups)
out=root/'mobility-by-comune.json'
out.write_text(json.dumps(report, ensure_ascii=False, separators=(',',':')),encoding='utf8')
print(len(seen), 'points;',len(groups), 'municipalities;', len(unresolved),'unresolved')
