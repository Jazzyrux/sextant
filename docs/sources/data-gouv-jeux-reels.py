#!/usr/bin/env python3
"""
Compte les jeux reellement differents du catalogue data.gouv.fr.

Le catalogue national (portail data-gouv-fr du MCP France) est lu par l'API
v1. On lit ensuite les en-tetes des ressources (profil tabulaire data.gouv ou
requete HTTP Range sur le debut du fichier), on calcule une empreinte de
schema, puis on agrege millesimes et declinaisons territoriales.

Usage :
  python3 docs/sources/data-gouv-jeux-reels.py [--catalog=/tmp/dg/catalog.jsonl]
      [--schemas=/tmp/dg/schemas.jsonl] [--fetch] [--extract] [--sample=N]
      [--seed=1] [--report=/tmp/dg/report.json]

Sans --fetch ni --extract, le script agrege les fichiers deja lus (schemas et
catalogue) et ecrit le rapport. Les fichiers de travail restent dans /tmp ou
dans le dossier indique, jamais dans le depot.
"""
import collections
import csv
import gzip
import io
import json
import os
import random
import re
import struct
import sys
import time
import unicodedata
import urllib.error
import urllib.request
import zipfile
import zlib
from concurrent.futures import ThreadPoolExecutor, as_completed

API = 'https://www.data.gouv.fr/api/1/datasets/'
HDR = {'User-Agent': 'sextant-analysis/1.0 (schema census; headers only)'}
DIRECT = {
    'csv', 'csv.gz', 'tsv', 'json', 'geojson', 'ndjson', 'jsonl',
    'xlsx', 'xls', 'ods', 'zip', 'shp', 'gpkg', 'kml', 'txt', 'xml', 'parquet',
}
BAD_URL = re.compile(
    r'atomArchive/GetResource|REQUEST=GetCapabilities|/explore/dataset/',
    re.I,
)
PREF = {
    'csv': 0, 'csv.gz': 1, 'tsv': 1, 'json': 2, 'geojson': 2, 'ndjson': 2,
    'jsonl': 2, 'xlsx': 3, 'ods': 4, 'xls': 4, 'zip': 5, 'shp': 5, 'gpkg': 6,
    'txt': 7, 'xml': 8, 'kml': 9, 'parquet': 10,
}


def arg_value(name, default=None):
    prefix = f'--{name}='
    for a in sys.argv[1:]:
        if a.startswith(prefix):
            return a[len(prefix):]
    return default


def has_flag(name):
    return f'--{name}' in sys.argv[1:]


def norm_fields(fields):
    out = []
    for f in fields:
        if not isinstance(f, str):
            continue
        s = f.strip().lower()
        s = ''.join(c for c in unicodedata.normalize('NFKD', s) if not unicodedata.combining(c))
        s = re.sub(r'[^a-z0-9]+', '_', s).strip('_')
        if s:
            out.append(s)
    seen = []
    st = set()
    for s in out:
        if s not in st:
            st.add(s)
            seen.append(s)
    return seen


def http_get(url, rng=None, timeout=10, maxbytes=65536):
    h = dict(HDR)
    if rng:
        h['Range'] = f'bytes={rng[0]}-{rng[1]}'
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as res:
        status = res.status
        data = res.read(maxbytes)
        cl = res.headers.get('content-length')
        cr = res.headers.get('content-range')
        ct = res.headers.get('content-type', '')
        return status, data, cl, cr, ct


def decode_first(data):
    for enc in ('utf-8-sig', 'utf-8', 'cp1252', 'latin-1'):
        try:
            return data.decode(enc)
        except Exception:
            pass
    return data.decode('latin-1', 'ignore')


def parse_csv_text(text):
    text = text.replace('\r\n', '\n').replace('\r', '\n')
    lines = [l for l in text.split('\n') if l.strip()][:8]
    if not lines:
        return []
    best = None
    bestscore = 0
    for l in lines[:5]:
        if l.startswith('sep='):
            continue
        for d in [';', ',', '\t', '|']:
            try:
                row = next(csv.reader([l], delimiter=d))
            except Exception:
                continue
            score = len(row)
            if score > bestscore:
                bestscore = score
                best = row
    return norm_fields(best or [])


def parse_json_schema(text):
    t = text.lstrip('\ufeff \t\r\n')
    m = re.search(r'"properties"\s*:\s*\{', t)
    if m:
        try:
            obj, _ = json.JSONDecoder().raw_decode(t[m.end() - 1:])
            if isinstance(obj, dict):
                return norm_fields(list(obj.keys()))
        except Exception:
            pass
        seg = t[m.end():m.end() + 4000]
        keys = re.findall(r'"([^"\\]{1,80})"\s*:', seg)
        if keys:
            return norm_fields(keys[:40])
    dec = json.JSONDecoder()
    try:
        if t.startswith('['):
            i = t.find('{')
            if i >= 0:
                obj, _ = dec.raw_decode(t[i:])
                if isinstance(obj, dict):
                    return norm_fields(list(obj.keys()))
        elif t.startswith('{'):
            obj, _ = dec.raw_decode(t)
            if isinstance(obj, dict):
                for k in ('results', 'data', 'records', 'items', 'rows', 'features'):
                    v = obj.get(k)
                    if isinstance(v, list) and v and isinstance(v[0], dict):
                        if k == 'features' and isinstance(v[0].get('properties'), dict):
                            return norm_fields(list(v[0]['properties'].keys()))
                        return norm_fields(list(v[0].keys()))
                return norm_fields(list(obj.keys()))
    except Exception:
        pass
    line = t.split('\n')[0]
    try:
        obj, _ = dec.raw_decode(line)
        if isinstance(obj, dict):
            return norm_fields(list(obj.keys()))
    except Exception:
        pass
    return []


class RemoteFile(io.RawIOBase):
    def __init__(self, url):
        self.url = url
        self.pos = 0
        self.size = None
        self.get_size()

    def get_size(self):
        try:
            st, data, cl, cr, ct = http_get(self.url, (0, 0), timeout=6, maxbytes=1)
            if cr and '/' in cr:
                self.size = int(cr.split('/')[-1])
            elif cl is not None and st == 206:
                self.size = int(cl)
        except Exception:
            self.size = None

    def readable(self):
        return True

    def seekable(self):
        return True

    def seek(self, off, whence=0):
        if whence == 0:
            self.pos = off
        elif whence == 1:
            self.pos += off
        elif whence == 2:
            if self.size is None:
                raise OSError('size unknown')
            self.pos = self.size + off
        return self.pos

    def tell(self):
        return self.pos

    def read(self, n=-1):
        if self.size is None:
            return b''
        if n < 0:
            n = self.size - self.pos
        if n <= 0 or self.pos >= self.size:
            return b''
        end = min(self.size - 1, self.pos + n - 1)
        st, data, cl, cr, ct = http_get(self.url, (self.pos, end), timeout=8, maxbytes=n)
        if st != 206:
            if self.pos != 0:
                raise OSError('range unsupported')
            data = data[:n]
        self.pos += len(data)
        return data


def xlsx_schema(fileobj):
    with zipfile.ZipFile(fileobj) as z:
        names = z.namelist()
        shared = []
        if 'xl/sharedStrings.xml' in names:
            x = z.read('xl/sharedStrings.xml').decode('utf-8', 'ignore')
            for m in re.finditer(r'<si[^>]*>(.*?)</si>', x, re.S):
                txt = ''.join(re.findall(r'<t[^>]*>(.*?)</t>', m.group(1), re.S))
                txt = re.sub(r'<[^>]+>', '', txt)
                shared.append(txt)
        sheets = [n for n in names if re.match(r'xl/worksheets/sheet\d+\.xml$', n)]
        sheets.sort()
        if not sheets:
            return []
        x = z.read(sheets[0]).decode('utf-8', 'ignore')
        m = re.search(r'<row[^>]*r="1"[^>]*>(.*?)</row>', x, re.S)
        if not m:
            m = re.search(r'<row[^>]*>(.*?)</row>', x, re.S)
        if not m:
            return []
        fields = []
        for c in re.finditer(r'<c[^>]*?(?:t="([^"]+)")?[^>]*>(.*?)</c>', m.group(1), re.S):
            typ = c.group(1)
            body = c.group(2)
            vm = re.search(r'<v>(.*?)</v>', body, re.S)
            tm = re.search(r'<t[^>]*>(.*?)</t>', body, re.S)
            val = ''
            if typ == 's' and vm:
                try:
                    val = shared[int(vm.group(1))]
                except Exception:
                    val = ''
            elif typ == 'inlineStr' and tm:
                val = tm.group(1)
            elif vm:
                val = vm.group(1)
            if val:
                fields.append(val)
        return norm_fields(fields)


def ods_schema(fileobj):
    with zipfile.ZipFile(fileobj) as z:
        if 'content.xml' not in z.namelist():
            return []
        x = z.read('content.xml').decode('utf-8', 'ignore')
        m = re.search(r'<table:table-row[^>]*>(.*?)</table:table-row>', x, re.S)
        if not m:
            return []
        fields = []
        for c in re.finditer(r'<table:table-cell[^>]*>(.*?)</table:table-cell>', m.group(1), re.S):
            txt = ''.join(re.findall(r'<text:p[^>]*>(.*?)</text:p>', c.group(1), re.S))
            txt = re.sub(r'<[^>]+>', '', txt).strip()
            if txt:
                fields.append(txt)
        return norm_fields(fields)


def zip_schema(data_or_file):
    z = zipfile.ZipFile(data_or_file)
    names = z.namelist()

    def rank(n):
        l = n.lower()
        if l.endswith('.dbf'):
            return 0
        if l.endswith('.csv'):
            return 1
        if l.endswith('.geojson') or l.endswith('.json'):
            return 2
        if l.endswith('.xlsx'):
            return 3
        if l.endswith('.txt'):
            return 4
        if l.endswith('.shp'):
            return 5
        return 9

    for n in sorted(names, key=rank):
        l = n.lower()
        info = z.getinfo(n)
        if info.file_size > 5_000_000:
            continue
        if l.endswith('.dbf'):
            b = z.read(n)
            if len(b) >= 32:
                num = b[8] | (b[9] << 8)
                fields = []
                off = 32
                while off + 32 <= len(b) and len(fields) < num and 0 < num < 1000:
                    raw = b[off:off + 11]
                    name = raw.split(b'\x00')[0].decode('latin-1', 'ignore').strip()
                    if name:
                        fields.append(name)
                    off += 32
                if fields:
                    return norm_fields(fields)
        elif l.endswith('.csv'):
            b = z.read(n)[:65536]
            return parse_csv_text(decode_first(b))
        elif l.endswith('.json') or l.endswith('.geojson'):
            b = z.read(n)[:131072]
            return parse_json_schema(decode_first(b))
        elif l.endswith('.xlsx'):
            return xlsx_schema(io.BytesIO(z.read(n)))
    return []


def raw_schema(url, fmt, maxbytes=65536):
    st, data, cl, cr, ct = http_get(url, (0, maxbytes - 1), timeout=6, maxbytes=maxbytes)
    if not data:
        return [], 'empty', {}
    if data[:2] == b'PK':
        try:
            if fmt in ('xlsx', 'xls') or 'spreadsheet' in ct:
                return xlsx_schema(io.BytesIO(data)) or [], 'bytes', {'http_status': st}
        except Exception:
            pass
        size = None
        try:
            if cr and '/' in cr:
                size = int(cr.split('/')[-1])
            elif cl and st == 206:
                size = int(cl)
        except Exception:
            pass
        try:
            if size is not None and size <= 3_000_000:
                st2, full, cl2, cr2, ct2 = http_get(url, None, timeout=12, maxbytes=size + 16)
                f = io.BytesIO(full)
                flds = zip_schema(f)
                if flds:
                    return flds, 'download', {'http_status': st2, 'size': len(full)}
            else:
                rf = RemoteFile(url)
                if rf.size is not None:
                    flds = zip_schema(rf)
                    if flds:
                        return flds, 'range-zip', {'http_status': st, 'size': rf.size}
        except Exception as e:
            return [], 'zip_err:' + str(e)[:50], {'http_status': st}
        return [], 'zip_nofields', {'http_status': st}
    if data[:2] == b'\x1f\x8b':
        try:
            dec = zlib.decompressobj(16 + zlib.MAX_WBITS)
            text = dec.decompress(data, 131072).decode('utf-8', 'ignore')
        except Exception:
            return [], 'gzip_err', {'http_status': st}
        return parse_csv_text(text), 'range', {'http_status': st, 'bytes': len(data)}
    if b'<html' in data[:500].lower():
        return [], 'html', {'http_status': st}
    text = decode_first(data)
    if fmt in ('csv', 'tsv', 'txt') or (fmt in ('zip', 'shp', '') and b',' in data[:200]):
        flds = parse_csv_text(text)
        return flds, 'range', {'http_status': st, 'bytes': len(data)}
    if fmt in ('json', 'geojson', 'ndjson', 'jsonl'):
        return parse_json_schema(text), 'range', {'http_status': st, 'bytes': len(data)}
    if fmt == 'xml':
        tags = re.findall(r'<([a-zA-Z_][\w:.-]*)[ >]', text[:8000])
        return norm_fields(tags[:30]), 'range', {'http_status': st, 'bytes': len(data)}
    if fmt == 'kml':
        return [], 'kml', {'http_status': st}
    if fmt == 'xls':
        return [], 'xls_binary', {'http_status': st}
    flds = parse_csv_text(text)
    if flds:
        return flds, 'range', {'http_status': st, 'bytes': len(data)}
    return [], 'unparsed:' + fmt, {'http_status': st}



def wfs_schema(url):
    u = re.sub(r'REQUEST=[A-Za-z]+', 'REQUEST=DescribeFeatureType', url)
    if 'VERSION=' not in u.upper():
        u += '&VERSION=2.0.0'
    st, data, cl, cr, ct = http_get(u, None, timeout=10, maxbytes=400000)
    text = decode_first(data)
    if 'ExceptionReport' in text or '<Exception' in text:
        return []
    fields = []
    for m in re.finditer(r'<sequence[^>]*>(.*?)</sequence>', text, re.S):
        for e in re.finditer(r'<element[^>]*name="([^"]+)"', m.group(1)):
            name = e.group(1)
            if name.lower() in ('geometry', 'geom', 'the_geom', 'shape', 'bbox'):
                continue
            fields.append(name)
    if not fields:
        for e in re.finditer(r'<element[^>]*name="([^"]+)"', text):
            name = e.group(1)
            if name.lower() not in ('geometry', 'geom', 'the_geom', 'shape', 'bbox'):
                fields.append(name)
        fields = fields[1:] if len(fields) > 1 else fields
    return norm_fields(fields)


def pick_candidates(d):
    rs = []
    for r in d['res']:
        u = r.get('url') or ''
        if not u:
            continue
        f = (r['format'] or '').lower()
        if r['ex'].get('analysis:parsing:parquet_url'):
            rs.append((0, r, 'profile'))
        elif f in DIRECT and not BAD_URL.search(u):
            rs.append((PREF.get(f, 9) + 1, r, 'raw'))
        elif f in ('wfs', 'ogc:wfs') and ('GetCapabilities' in u or 'REQUEST=' in u):
            rs.append((11, r, 'wfs'))
    rs.sort(key=lambda x: (x[0], len(x[1].get('url') or '')))
    return rs[:2]


def extract_dataset(d):
    cands = pick_candidates(d)
    if not cands:
        for r in d['res']:
            s = r.get('schema') or {}
            if isinstance(s, dict) and s.get('name'):
                return {'id': d['id'], 'method': 'scdl', 'format': r.get('format'),
                        'status': 'scdl_fallback', 'header': [], 'schema_name': s['name']}
        return {'id': d['id'], 'method': 'none', 'status': 'no_content_resource',
                'header': [], 'nres': len(d['res'])}
    reasons = []
    for pri, r, kind in cands:
        rid = r['id']
        fmt = (r.get('format') or '').lower()
        url = r['url']
        if kind == 'profile':
            try:
                st, data, cl, cr, ct = http_get(
                    f'https://tabular-api.data.gouv.fr/api/resources/{rid}/profile/',
                    None, timeout=8, maxbytes=300000)
                j = json.loads(data.decode('utf-8', 'ignore'))
                hdr = norm_fields(j.get('profile', {}).get('header') or j.get('header') or [])
                if hdr:
                    return {'id': d['id'], 'method': 'tabular-profile', 'resource': rid,
                            'format': fmt, 'status': 'ok', 'header': hdr}
                reasons.append('profile-empty')
            except Exception as e:
                reasons.append('profile-' + type(e).__name__ + ':' + str(e)[:30])
            if fmt in DIRECT and not BAD_URL.search(url):
                try:
                    hdr, meth, meta = raw_schema(url, fmt)
                    if hdr:
                        return {'id': d['id'], 'method': meth, 'resource': rid,
                                'format': fmt, 'status': 'ok', 'header': hdr, **meta}
                    reasons.append(meth)
                except Exception as e:
                    reasons.append('raw-' + type(e).__name__ + ':' + str(e)[:30])
            continue
        if kind == 'wfs':
            try:
                hdr = wfs_schema(url)
                if hdr:
                    return {'id': d['id'], 'method': 'wfs-dft', 'resource': rid,
                            'format': 'wfs', 'status': 'ok', 'header': hdr}
                reasons.append('wfs-empty')
            except Exception as e:
                reasons.append('wfs-' + type(e).__name__ + ':' + str(e)[:30])
            continue
        try:
            hdr, meth, meta = raw_schema(url, fmt)
            if hdr:
                return {'id': d['id'], 'method': meth, 'resource': rid,
                        'format': fmt, 'status': 'ok', 'header': hdr, **meta}
            reasons.append(meth)
        except Exception as e:
            reasons.append(type(e).__name__ + ':' + str(e)[:40])
    for r in d['res']:
        s = r.get('schema') or {}
        if isinstance(s, dict) and s.get('name'):
            return {'id': d['id'], 'method': 'scdl', 'format': r.get('format'),
                    'status': 'scdl_fallback', 'header': [], 'schema_name': s['name'],
                    'reasons': reasons[:3]}
    return {'id': d['id'], 'method': 'none', 'status': 'unread', 'header': [],
            'reasons': reasons[:3]}


def fetch_catalog(path, page_size=1000, workers=8):
    first = get_json(f'{API}?page=1&page_size={page_size}')
    total = first['total']
    pages = (total + page_size - 1) // page_size

    def compact(ds):
        res = []
        for r in ds.get('resources') or []:
            ex = r.get('extras') or {}
            res.append({
                'id': r.get('id'), 'title': r.get('title'),
                'format': (r.get('format') or '').lower(), 'mime': r.get('mime'),
                'url': r.get('url'), 'filesize': r.get('filesize'),
                'filetype': r.get('filetype'), 'schema': r.get('schema'),
                'checksum': r.get('checksum'),
                'ex': {k: ex[k] for k in (
                    'analysis:mime-type', 'analysis:content-length',
                    'analysis:parsing:parquet_url', 'analysis:checksum',
                    'check:status', 'check:available',
                    'check:headers:content-type') if k in ex},
            })
        return {
            'id': ds.get('id'), 'title': ds.get('title'), 'slug': ds.get('slug'),
            'tags': ds.get('tags'), 'license': ds.get('license'),
            'org': (ds.get('organization') or {}).get('name'),
            'spatial': ds.get('spatial'), 'temporal': ds.get('temporal_coverage'),
            'schema': ds.get('schema'), 'created': ds.get('created_at'),
            'modified': ds.get('last_modified'), 'res': res,
        }

    seen = set()
    out = open(path, 'w', encoding='utf-8')
    n = 0

    def write_page(data):
        nonlocal n
        for ds in data:
            if ds['id'] in seen:
                continue
            seen.add(ds['id'])
            out.write(json.dumps(compact(ds), ensure_ascii=False) + '\n')
            n += 1

    write_page(first['data'])
    with ThreadPoolExecutor(max_workers=workers) as pool:
        fut = {pool.submit(get_json, f'{API}?page={p}&page_size={page_size}'): p
               for p in range(2, pages + 1)}
        for f in as_completed(fut):
            try:
                write_page(f.result()['data'])
            except Exception as e:
                print('FAIL page', fut[f], e, file=sys.stderr, flush=True)
    out.close()
    print(f'catalogue: {n} fiches uniques, {total} annoncees, {pages} pages', flush=True)


def get_json(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=HDR)
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read())
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(2 * (i + 1))


def run_extract(catalog_path, out_path, sample=None, seed=1, only_ids=None):
    ds = [json.loads(l) for l in open(catalog_path, encoding='utf-8')]
    if only_ids:
        wanted = set(only_ids)
        ds = [d for d in ds if d['id'] in wanted]
    if sample:
        random.seed(seed)
        ds = random.sample(ds, min(sample, len(ds)))
    out = open(out_path, 'w', encoding='utf-8')
    t0 = time.time()
    stats = collections.Counter()
    methods = collections.Counter()
    formats = collections.Counter()
    errs = collections.Counter()
    totalbytes = 0
    done = 0
    with ThreadPoolExecutor(max_workers=64) as pool:
        futs = [pool.submit(extract_dataset, d) for d in ds]
        for f in as_completed(futs):
            try:
                r = f.result()
            except Exception as e:
                r = {'id': '?', 'method': 'crash', 'status': 'crash', 'header': [],
                     'reasons': [str(e)[:80]]}
            out.write(json.dumps(r, ensure_ascii=False) + '\n')
            done += 1
            stats[r['status']] += 1
            methods[r['method']] += 1
            formats[r.get('format') or ''] += 1
            if r['status'] not in ('ok', 'scdl_fallback'):
                for x in (r.get('reasons') or [r.get('status')]):
                    errs[str(x).split(':')[0]] += 1
            if r.get('bytes'):
                totalbytes += r['bytes']
            if done % 1000 == 0:
                print(f'{done}/{len(ds)} {time.time() - t0:.1f}s status={dict(stats)}', flush=True)
    out.close()
    print('DONE', len(ds), 'in', round(time.time() - t0, 1), 's', flush=True)
    print('status', stats, flush=True)
    print('methods', methods, flush=True)
    print('formats', formats.most_common(15), flush=True)
    print('errors', errs.most_common(20), flush=True)
    print('total range bytes', totalbytes, flush=True)


DROP_TECH = {
    'geometry', 'geom', 'the_geom', 'geo_shape', 'geo_point', 'geo_point_2d',
    'wkb_geometry', 'shape', 'bbox', 'objectid', 'ogc_fid', 'fid', 'gid',
    'geolocalisation',
}
WEAK_SUBJECTS = {
    'test', 'essai', 'demo', 'exemple', 'document', 'doc', 'fichier', 'tableau',
    'sans', 'titre', 'data', 'donnee', 'jeu', 'description', 'autre', 'divers',
}
TECH_RS = {
    'de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'en', 'et',
    'pour', 'par', 'sur', 'dans', 'avec', 'sans', 'un', 'une', 'ce', 'cette', 'ces',
    'son', 'sa', 'ses', 'leurs', 'leur', 'ou', 'est', 'sont', 'vers', 'chez',
    'entre', 'sous', 'dont',
}
GENERIC_TOKENS = {
    'jeu', 'jeux', 'donnees', 'donnee', 'dataset', 'datasets', 'open', 'opendata',
    'data', 'datafile', 'millesime', 'edition', 'version', 'annuel', 'annuelle',
    'fichier', 'fichiers', 'table', 'liste', 'base', 'extraction', 'extrait',
    'export', 'csv', 'json', 'geojson', 'shp', 'shapefile', 'xlsx', 'pdf',
    'commune', 'communes', 'departement', 'departements', 'region', 'regions',
    'territoire', 'territoires', 'national', 'nationale', 'nationaux',
    'francais', 'francaise', 'france', 'metropolitaine', 'metropole', 'hexagone',
    'outre', 'mer', 'fr', 'text', 'texte', 'none', 'null', 'auvergne', 'rhone',
    'alpes', 'organisation', 'structure', 'editeur', 'fournisseur', 'ville',
    'agglomeration', 'communaute', 'departemental', 'departementale', 'regional',
    'regionale', 'syndicat',
}
ACRONYMS = [
    (r'\bplans? (?:locaux|local) d urbanisme intercommunaux?\b', 'plui'),
    (r'\bplans? (?:locaux|local) d urbanisme\b', 'plu'),
    (r'\bbase adresse locale\b', 'bal'),
    (r'\badresse locale\b', 'bal'),
    (r'\bplans? de prevention des risques? naturels?\b', 'pprn'),
    (r'\bplans? de prevention des risques? technologiques?\b', 'pprt'),
    (r'\bplans? de prevention (?:des|du) risques?\b', 'ppr'),
    (r'\bterritoires? a risques? d inondation\b', 'tri'),
    (r'\bschemas? de coherence territoriale\b', 'scot'),
    (r'\binfrastructures? de recharge pour vehicules electriques\b', 'irve'),
    (r'\bdefibrillateurs? automatises? externes?\b', 'dae'),
    (r'\bplan cadastral informatise\b', 'pci'),
    (r'\bbase adresse nationale\b', 'ban'),
    (r'\bdemandes? de valeurs foncieres?\b', 'dvf'),
    (r'\bvaleurs foncieres?\b', 'dvf'),
    (r'\brecensement de la population\b', 'rp'),
    (r'\betablissements? recevant du public\b', 'erp'),
    (r'\bplans? de protection de l atmosphere\b', 'ppa'),
    (r'\baires? d accueil des gens du voyage\b', 'aagv'),
]
ACRONYMS = [(re.compile(a), b) for a, b in ACRONYMS]
YEAR_RE = re.compile(r'\b(?:19|20)\d{2}\b')
CODEDEP_RE = re.compile(r'(?:0[1-9]|[1-8][0-9]|9[0-5]|2[ab]|97[1-6])')
NONALNUM_RE = re.compile(r'[^a-z0-9]+')


def clean_text(s):
    s = unicodedata.normalize('NFKD', (s or '').lower())
    return ''.join(c for c in s if not unicodedata.combining(c))


def ensure_geo(geo_dir):
    os.makedirs(geo_dir, exist_ok=True)
    files = {
        'departements.json': 'https://geo.api.gouv.fr/departements?fields=nom,code,region&format=json',
        'regions.json': 'https://geo.api.gouv.fr/regions?fields=nom,code&format=json',
        'communes_pop.json': 'https://geo.api.gouv.fr/communes?fields=nom,code,codeDepartement,population&format=json',
    }
    for name, url in files.items():
        path = os.path.join(geo_dir, name)
        if not os.path.exists(path):
            req = urllib.request.Request(url, headers=HDR)
            with urllib.request.urlopen(req, timeout=90) as r:
                data = r.read()
            with open(path, 'wb') as f:
                f.write(data)
    return load_geo(geo_dir)


def load_geo(geo_dir):
    deps = json.load(open(os.path.join(geo_dir, 'departements.json'), encoding='utf-8'))
    regs = json.load(open(os.path.join(geo_dir, 'regions.json'), encoding='utf-8'))
    coms = json.load(open(os.path.join(geo_dir, 'communes_pop.json'), encoding='utf-8'))
    terr = set()
    phrases = set()
    small_single = set()
    dept_name_to_code = {}
    dept_codes = {}
    region_names = set()
    for r in regs:
        n = clean_text(r['nom'])
        terr.add(n)
        region_names.add(n)
        if ' ' in n or '-' in n:
            p = n.replace('-', ' ').strip()
            if len(p) >= 5:
                phrases.add(p)
    for d in deps:
        n = clean_text(d['nom'])
        terr.add(n)
        terr.add(clean_text(d['code']))
        dept_name_to_code[n] = d['code'].upper()
        dept_codes[d['code'].upper()] = n
        if ' ' in n or '-' in n:
            p = n.replace('-', ' ').strip()
            if len(p) >= 5:
                phrases.add(p)
    for c in coms:
        n = clean_text(c['nom'])
        if ' ' in n or '-' in n:
            p = n.replace('-', ' ').strip()
            if len(p) >= 5:
                phrases.add(p)
        elif (c.get('population') or 0) >= 2000 and len(n) >= 3:
            terr.add(n)
        elif len(n) >= 3:
            small_single.add(str(c.get('nom') or '').strip())
    phrase_by_first = {}
    for p in phrases:
        w = p.split()
        phrase_by_first.setdefault(w[0], set()).add(len(w))
    return {
        'terr': terr, 'phrases': phrases, 'phrase_by_first': phrase_by_first,
        'dept_name_to_code': dept_name_to_code, 'dept_codes': dept_codes,
        'region_names': region_names, 'small_single': small_single,
    }


def stem(t):
    if len(t) > 4 and t.endswith('s') and not t.endswith('ss'):
        return t[:-1]
    return t


PPRN_BASE = {'pprn', 'pprt', 'ppr'}


def canonical_domain(tokens):
    toks = set(tokens)
    base = 'pprt' if 'pprt' in toks else ('pprn' if ('pprn' in toks or 'ppri' in toks or 'pprif' in toks) else ('ppr' if 'ppr' in toks else None))
    if base:
        if 'alea' in toks:
            typ = 'alea'
        elif 'cote' in toks and ('eau' in toks or 'haute' in toks):
            typ = 'cote_haute_eau'
        elif 'perimetre' in toks:
            typ = 'perimetre'
        elif 'prescription' in toks:
            typ = 'prescription'
        elif 'casier' in toks:
            typ = 'casier'
        elif 'enjeu' in toks:
            typ = 'enjeux'
        elif toks & {'information', 'informatif'}:
            typ = 'information'
        elif toks & {'reglementaire', 'reglementee', 'reglemente', 'reglement', 'zonage', 'zone'}:
            typ = 'zonage_reglemente'
        elif toks & {'servitude', 'assiette', 'generateur'}:
            typ = 'servitude'
        else:
            typ = 'autre'
        return f'{base}_{typ}'
    if 'plui' in toks or 'plu' in toks:
        base = 'plu'
        if 'prescription' in toks:
            if 'surfacique' in toks:
                typ = 'prescription_surfacique'
            elif 'lineaire' in toks or 'lineraire' in toks:
                typ = 'prescription_lineaire'
            elif 'ponctuelle' in toks:
                typ = 'prescription_ponctuelle'
            else:
                typ = 'prescription'
        elif toks & {'zonage', 'zone'}:
            typ = 'zonage'
        elif toks & {'information', 'informatif'}:
            typ = 'information'
        elif toks & {'emprise', 'emplacement', 'reserve'}:
            typ = 'emplacement_reserve'
        elif toks & {'secteur', 'nuisance', 'protection'}:
            typ = 'secteur'
        elif 'limite' in toks:
            typ = 'limite'
        else:
            typ = 'document'
        return f'{base}_{typ}'
    return None

def schema_subject(name):
    short = str(name).split('/')[-1]
    s = clean_text(short).replace('-', ' ').replace('_', ' ')
    s = NONALNUM_RE.sub(' ', s)
    drop = {'schema', 'etalab', 'datagouv', 'scdl', 'cnigfr', 'cnig', 'fr', 'standard', 'format', 'ontology'}
    toks = [stem(t) for t in s.split() if t not in drop]
    return ' '.join(sorted(set(toks)))


def subject_key(title, geo, org=''):
    s = clean_text(title)
    s = s.replace('-', ' ').replace("'", ' ').replace('\u2019', ' ')
    if org:
        o = clean_text(org).replace('-', ' ').replace("'", ' ').replace('\u2019', ' ')
        o = NONALNUM_RE.sub(' ', o)
        o = ' '.join(o.split())
        if len(o) >= 4:
            s = s.replace(o, ' ')
    s = NONALNUM_RE.sub(' ', s)
    s = ' '.join(s.split())
    s = YEAR_RE.sub(' ', s)
    for rx, rep in ACRONYMS:
        s = rx.sub(rep, s)
    toks = s.split()
    out = []
    i = 0
    phr = geo['phrases']
    by_first = geo['phrase_by_first']
    terr = geo['terr']
    while i < len(toks):
        first = toks[i]
        matched = False
        if first in by_first:
            for n in sorted(by_first[first], reverse=True):
                if i + n <= len(toks) and ' '.join(toks[i:i + n]) in phr:
                    i += n
                    matched = True
                    break
        if matched:
            continue
        t = toks[i]
        i += 1
        if t in TECH_RS or t in GENERIC_TOKENS or t in terr:
            continue
        if CODEDEP_RE.fullmatch(t):
            continue
        if len(t) == 1 and t != 'a':
            continue
        out.append(stem(t))
    canon = canonical_domain(out)
    if canon:
        return canon
    return ' '.join(sorted(set(out)))


def semantic_fields(header):
    f = [x for x in header if x not in DROP_TECH]
    return f or list(header)


def jaccard(a, b):
    if not a or not b:
        return 0.0
    inter = len(a & b)
    if not inter:
        return 0.0
    return inter / len(a | b)


class DSU:
    def __init__(self):
        self.p = {}

    def add(self, x):
        if x not in self.p:
            self.p[x] = x

    def find(self, x):
        self.add(x)
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[rb] = ra


def prepare_records(catalog, schemas, geo):
    sch = {r['id']: r for r in schemas}
    recs = []
    for d in catalog:
        s = sch.get(d['id'], {'status': 'no_content_resource', 'header': []})
        status = s.get('status', 'no_content_resource')
        header = s.get('header') or []
        read = status == 'ok' and bool(header)
        fields = semantic_fields(header) if read else []
        named = sorted({(r.get('schema') or {}).get('name')
                        for r in d.get('res', [])
                        if isinstance(r.get('schema'), dict) and (r.get('schema') or {}).get('name')})
        subject = ''
        if named:
            subject = schema_subject(named[0])
        if not subject:
            subject = subject_key(d['title'], geo, d.get('org') or '')
        weak = (not subject) or (subject in WEAK_SUBJECTS) or all(
            t in WEAK_SUBJECTS for t in subject.split())
        org = clean_text(d.get('org') or '')
        group = f'{subject}|org:{org}' if weak else subject
        if weak and not org:
            group = f'{subject}|id:{d["id"]}'
        recs.append({
            'id': d['id'], 'title': d['title'], 'org': d.get('org'),
            'subject': subject, 'tokens': frozenset(subject.split()),
            'weak': weak, 'group': group, 'read': read, 'status': status,
            'fields': fields, 'fset': frozenset(fields),
            'schema_key': '|'.join(sorted(fields)) if fields else None,
            'method': s.get('method'), 'format': s.get('format'),
            'schema_name': s.get('schema_name'), 'reasons': s.get('reasons') or [],
            'nres': s.get('nres'),
        })
    return recs


def build_clusters(recs, threshold=0.75, union_subject=True, unread_mode='attach'):
    groups = collections.defaultdict(list)
    for r in recs:
        groups[r['group']].append(r)
    clusters = []
    for gkey, items in groups.items():
        read_items = [r for r in items if r['read']]
        other_items = [r for r in items if not r['read']]
        by_schema = collections.defaultdict(list)
        for r in read_items:
            by_schema[r['schema_key']].append(r)
        keys = list(by_schema.keys())
        dsu = DSU()
        for k in keys:
            dsu.add(k)
        for i in range(len(keys)):
            ki = keys[i]
            if len(keys) > 1:
                for j in range(i + 1, len(keys)):
                    kj = keys[j]
                    if jaccard(by_schema[ki][0]['fset'], by_schema[kj][0]['fset']) >= threshold:
                        dsu.union(ki, kj)
        comps = collections.defaultdict(list)
        for k in keys:
            comps[dsu.find(k)].extend(by_schema[k])
        comp_list = list(comps.values())
        if comp_list:
            # representative fields = fields of the largest schema group
            for mem in comp_list:
                rep = max(mem, key=lambda x: len(x['fields']))
                clusters.append({
                    'members': mem, 'subject': items[0]['subject'],
                    'weak': items[0]['weak'], 'fields': rep['fields'],
                    'schema_key': '|'.join(sorted(rep['fields'])),
                    'has_schema': True,
                })
            if other_items:
                if len(comp_list) == 1:
                    clusters[-1]['members'] += other_items
                elif unread_mode == 'attach':
                    largest = max(range(len(clusters) - len(comp_list), len(clusters)),
                                  key=lambda idx: len(clusters[idx]['members']))
                    clusters[largest]['members'] += other_items
                else:
                    clusters.append({
                        'members': other_items, 'subject': items[0]['subject'],
                        'weak': items[0]['weak'], 'fields': [], 'schema_key': None,
                        'has_schema': False,
                    })
        else:
            if other_items:
                clusters.append({
                    'members': other_items, 'subject': items[0]['subject'],
                    'weak': items[0]['weak'], 'fields': [], 'schema_key': None,
                    'has_schema': False,
                })
    if union_subject:
        by_schema = collections.defaultdict(list)
        for idx, c in enumerate(clusters):
            if c['has_schema'] and not c['weak'] and c['subject']:
                by_schema[c['schema_key']].append(idx)
        dsu = DSU()
        for idx in range(len(clusters)):
            dsu.add(idx)
        for sk, idxs in by_schema.items():
            if len(idxs) < 2:
                continue
            token_sets = [frozenset(clusters[i]['subject'].split()) for i in idxs]
            for a_i in range(len(idxs)):
                ta = token_sets[a_i]
                if not ta:
                    continue
                for b_i in range(a_i + 1, len(idxs)):
                    tb = token_sets[b_i]
                    if not (ta & tb):
                        continue
                    if jaccard(ta, tb) >= 0.5 or ta <= tb or tb <= ta:
                        dsu.union(idxs[a_i], idxs[b_i])
        merged = collections.defaultdict(list)
        for idx, c in enumerate(clusters):
            merged[dsu.find(idx)].append(c)
        out = []
        for root, parts in merged.items():
            if len(parts) == 1:
                out.append(parts[0])
                continue
            members = []
            fields = []
            for p in parts:
                members.extend(p['members'])
                if len(p['fields']) > len(fields):
                    fields = p['fields']
            out.append({
                'members': members, 'subject': parts[0]['subject'],
                'weak': False, 'fields': fields,
                'schema_key': '|'.join(sorted(fields)), 'has_schema': True,
                'merged_subjects': sorted(set(p['subject'] for p in parts))[:6],
            })
        clusters = out
    # Second pass: same/near schema and very close subject, even if exact keys differ.
    if not union_subject:
        return clusters
    candidates = [i for i, c in enumerate(clusters)
                  if c['has_schema'] and not c['weak'] and c['subject']]
    token_freq = collections.Counter()
    for i in candidates:
        for t in set(clusters[i]['subject'].split()):
            token_freq[t] += 1
    buckets = collections.defaultdict(list)
    for i in candidates:
        for t in set(clusters[i]['subject'].split()):
            if 2 <= token_freq[t] <= 200:
                buckets[t].append(i)
    pairs = set()
    for t, idxs in buckets.items():
        if len(idxs) > 200:
            continue
        for a in range(len(idxs)):
            for b in range(a + 1, len(idxs)):
                pairs.add((idxs[a], idxs[b]))
    dsu2 = DSU()
    for i in candidates:
        dsu2.add(i)
    fsets = {i: frozenset(clusters[i]['fields']) for i in candidates}
    tsets = {i: frozenset(clusters[i]['subject'].split()) for i in candidates}
    for a, b in pairs:
        ta, tb = tsets[a], tsets[b]
        if not (ta & tb):
            continue
        if not (jaccard(ta, tb) >= 0.5 or ta <= tb or tb <= ta):
            continue
        if jaccard(fsets[a], fsets[b]) >= threshold:
            dsu2.union(a, b)
    if pairs:
        merged2 = collections.defaultdict(list)
        for idx, c in enumerate(clusters):
            merged2[dsu2.find(idx) if idx in fsets else idx].append((idx, c))
        out2 = []
        for root, parts in merged2.items():
            if len(parts) == 1:
                out2.append(parts[0][1])
                continue
            members = []
            fields = []
            for _, p in parts:
                members.extend(p['members'])
                if len(p['fields']) > len(fields):
                    fields = p['fields']
            out2.append({
                'members': members, 'subject': parts[0][1]['subject'],
                'weak': False, 'fields': fields,
                'schema_key': '|'.join(sorted(fields)), 'has_schema': True,
                'merged_subjects': sorted(set(p['subject'] for _, p in parts))[:6],
            })
        clusters = out2
    return clusters


def detect_territories(text, geo):
    s = clean_text(text or '')
    codes = set()
    regions = set()
    for m in re.finditer(r'(?<![0-9])(0[1-9]|[1-8][0-9]|9[0-5]|2[ab]|97[1-6])(?![0-9])', s):
        codes.add(m.group(1).upper())
    words = set(re.findall(r'[a-z0-9]+', s))
    for name, code in geo['dept_name_to_code'].items():
        if ' ' in name or '-' in name:
            if name.replace('-', ' ') in re.sub(r'[^a-z0-9]+', ' ', s):
                codes.add(code)
        elif name in words:
            codes.add(code)
    for rn in geo['region_names']:
        if rn in words or ((' ' in rn or '-' in rn) and rn.replace('-', ' ') in re.sub(r'[^a-z0-9]+', ' ', s)):
            regions.add(rn)
    return codes, regions


def build_report(catalog, schemas, geo):
    recs = prepare_records(catalog, schemas, geo)
    by_id = {r['id']: r for r in recs}
    total = len(recs)
    # Coverage and blocker counts
    status_counts = collections.Counter(r['status'] for r in recs)
    methods = collections.Counter(r['method'] for r in recs if r['status'] == 'ok')
    formats = collections.Counter(r['format'] or '(absent)' for r in recs if r['status'] == 'ok')
    reason_counts = collections.Counter()
    for r in recs:
        if r['status'] in ('unread', 'no_content_resource'):
            reasons = r['reasons'] or [r['status']]
            cat = str(reasons[0]).split(':')[0]
            reason_counts[cat] += 1
   # no_content breakdown by resource formats
    cat_by_id = {d['id']: d for d in catalog}
    no_content = [r for r in recs if r['status'] == 'no_content_resource']
    nc_formats = collections.Counter()
    nc_split = collections.Counter()
    for r in no_content:
        d = cat_by_id[r['id']]
        fs = tuple(sorted(set((x['format'] or '(vide)') for x in d['res'])))[:3] or ('(aucune ressource)',)
        nc_formats['+'.join(fs)] += 1
        if not d['res']:
            nc_split['aucune_ressource'] += 1
        elif any(not (x.get('url') or '') for x in d['res']):
            nc_split['ressource_sans_url'] += 1
        elif any((x['format'] or '').lower() in DIRECT and not BAD_URL.search(x.get('url') or '') for x in d['res']):
            nc_split['ressource_directe_non_lue'] += 1
        else:
            nc_split['service_pdf_ou_page_seulement'] += 1
    # main clustering
    clusters = build_clusters(recs, threshold=0.75, union_subject=True, unread_mode='attach')
    clusters.sort(key=lambda c: -len(c['members']))
    variants = {
        'central (0.75, union sujet, non lus rattaches)': len(clusters),
        'strict (0.90, union sujet, non lus separes)': len(build_clusters(recs, 0.9, True, 'separate')),
        'large (0.60, union sujet, non lus rattaches)': len(build_clusters(recs, 0.6, True, 'attach')),
        'sans union inter-sujets (0.75, non lus rattaches)': len(build_clusters(recs, 0.75, False, 'attach')),
        'exact schema (1.0, union sujet, non lus rattaches)': len(build_clusters(recs, 1.0, True, 'attach')),
    }
    # Verification
    assigned = [m['id'] for c in clusters for m in c['members']]
    checks = {
        'fiches_catalogue': total,
        'fiches_assignees': len(assigned),
        'fiches_uniques_assignees': len(set(assigned)),
        'fiches_manquantes': len(set(by_id) - set(assigned)),
        'doublons_affectation': len(assigned) - len(set(assigned)),
        'clusters': len(clusters),
    }
    # Top 30
    top = []
    for c in clusters[:30]:
        titles = collections.Counter(m['title'] for m in c['members'])
        label = titles.most_common(1)[0][0]
        codes = set()
        regions = set()
        years = set()
        orgs = set()
        for m in c['members']:
            rid = m['id']
            d = cat_by_id[rid]
            orgs.add(m.get('org') or '')
            txt = ' '.join([d.get('title') or '', m.get('org') or '', str(d.get('spatial') or '')])
            cc, rr = detect_territories(txt, geo)
            codes |= cc
            regions |= rr
            for y in re.findall(r'\b(?:19|20)\d{2}\b', d.get('title') or ''):
                years.add(y)
            tc = str(d.get('temporal_coverage') or '')
            for y in re.findall(r'(?:19|20)\d{2}', tc):
                years.add(y)
        read_n = sum(1 for m in c['members'] if m['read'])
        top.append({
            'label': label, 'subject': c['subject'],
            'merged_subjects': c.get('merged_subjects'),
            'fiches': len(c['members']),
            'headers_read': read_n,
            'schema_fields': c['fields'][:12],
            'schema_n_fields': len(c['fields']),
            'departments': sorted(codes), 'n_departments': len(codes),
            'regions': sorted(regions),
            'years': sorted(years), 'n_years': len(years),
            'organizations': len(orgs - {''}),
        })
    # same schema, distinct subjects (proof of non-merging)
    schema_groups = collections.defaultdict(list)
    for c in clusters:
        if c['has_schema'] and not c['weak']:
            schema_groups[c['schema_key']].append(c)
    same_schema = []
    for sk, cs in sorted(schema_groups.items(), key=lambda kv: -len(kv[1]))[:12]:
        if len(cs) < 2:
            continue
        same_schema.append({
            'schema_fields': cs[0]['fields'][:12],
            'n_fields': len(cs[0]['fields']),
            'n_clusters': len(cs),
            'top_subjects': [
                {'subject': x['subject'], 'fiches': len(x['members']),
                 'label': collections.Counter(m['title'] for m in x['members']).most_common(1)[0][0]}
                for x in sorted(cs, key=lambda x: -len(x['members']))[:6]
            ],
        })
    sizes = collections.Counter()
    for c in clusters:
        n = len(c['members'])
        if n == 1:
            sizes['1'] += 1
        elif n <= 5:
            sizes['2-5'] += 1
        elif n <= 20:
            sizes['6-20'] += 1
        elif n <= 100:
            sizes['21-100'] += 1
        else:
            sizes['>100'] += 1
    return {
        'checks': checks,
        'coverage': {
            'status': dict(status_counts),
            'headers_ok': status_counts.get('ok', 0),
            'headers_rate': round(status_counts.get('ok', 0) / total * 100, 2),
            'methods': dict(methods),
            'formats': dict(formats.most_common()),
            'blocker_reasons': dict(reason_counts.most_common()),
            'no_content_formats': dict(nc_formats.most_common(15)),
            'no_content_split': dict(nc_split),
            'range_bytes': sum((x.get('bytes') or 0) for x in schemas),
            'download_bytes': sum((x.get('size') or 0) for x in schemas if x.get('method') == 'download'),
        },
        'variants': variants,
        'cluster_sizes': dict(sizes),
        'top30': top,
        'same_schema_distinct': same_schema,
    }


if __name__ == '__main__':
    cat = arg_value('catalog', '/tmp/dg/catalog.jsonl')
    sch = arg_value('schemas', '/tmp/dg/schemas.jsonl')
    geo_dir = arg_value('geo-dir', '/tmp/dg')
    if has_flag('fetch'):
        fetch_catalog(cat)
    if has_flag('extract'):
        sample = arg_value('sample')
        only = arg_value('only-ids')
        only_ids = json.load(open(only, encoding='utf-8')) if only else None
        run_extract(cat, sch, int(sample) if sample else None, int(arg_value('seed', 1)),
                    only_ids)
        sys.exit(0)
    if has_flag('report'):
        catalog = [json.loads(l) for l in open(cat, encoding='utf-8')]
        schemas = [json.loads(l) for l in open(sch, encoding='utf-8')]
        geo = ensure_geo(geo_dir)
        report = build_report(catalog, schemas, geo)
        out_path = arg_value('report-out', '/tmp/dg/report.json')
        with open(out_path, 'w', encoding='utf-8') as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
        print(json.dumps(report['checks'], ensure_ascii=False, indent=2))
        print(json.dumps(report['variants'], ensure_ascii=False, indent=2))
        print(json.dumps(report['coverage']['status'], ensure_ascii=False))
        print('report ->', out_path)
