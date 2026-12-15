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
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
import zlib
from concurrent.futures import ThreadPoolExecutor, as_completed

API = 'https://www.data.gouv.fr/api/1/datasets/'
HDR = {'User-Agent': 'Mozilla/5.0 (compatible; sextant-analysis/1.0; schema census, headers only)'}
DIRECT = {
    'csv', 'csv.gz', 'tsv', 'json', 'geojson', 'ndjson', 'jsonl',
    'xlsx', 'xls', 'ods', 'zip', 'shp', 'gpkg', 'kml', 'txt', 'xml', 'parquet',
    'mapinfo tab', 'mapinfo mif', 'mif', 'tab', 'geopackage', 'csv/utf8', 'utf8', 'dbf',
}
BAD_URL = re.compile(
    r'atomArchive/GetResource|REQUEST=GetCapabilities|/explore/dataset/',
    re.I,
)
PREF = {
    'csv': 0, 'csv/utf8': 0, 'utf8': 1, 'csv.gz': 1, 'tsv': 1, 'json': 2,
    'geojson': 2, 'ndjson': 2, 'jsonl': 2, 'xlsx': 3, 'ods': 4, 'xls': 4,
    'zip': 5, 'shp': 5, 'gpkg': 6, 'geopackage': 6, 'mapinfo tab': 6,
    'mapinfo mif': 7, 'mif': 7, 'tab': 6, 'txt': 7, 'xml': 8, 'kml': 9,
    'parquet': 10,
}
EXT_FMT = {
    '.csv': 'csv', '.csv.gz': 'csv.gz', '.tsv': 'tsv', '.json': 'json',
    '.geojson': 'geojson', '.ndjson': 'ndjson', '.jsonl': 'jsonl',
    '.xlsx': 'xlsx', '.xls': 'xls', '.ods': 'ods', '.zip': 'zip',
    '.shp': 'shp', '.gpkg': 'gpkg', '.kml': 'kml', '.txt': 'txt',
    '.xml': 'xml', '.parquet': 'parquet', '.tab': 'mapinfo tab',
    '.mif': 'mapinfo mif',
}

def url_fmt(url):
    path = urllib.parse.urlparse(url or '').path.lower()
    for ext, fmt in EXT_FMT.items():
        if path.endswith(ext):
            return fmt
    return ''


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


DEADLINE = threading.local()


def http_get(url, rng=None, timeout=10, maxbytes=65536):
    dl = getattr(DEADLINE, 't', None)
    if dl is not None:
        rem = dl - time.time()
        if rem <= 0:
            raise TimeoutError('task deadline')
        timeout = min(timeout, max(1.0, rem))
    try:
        url = urllib.parse.quote(url, safe=":/?#[]@!$&'()*+,;=%~-._")
    except Exception:
        pass
    h = dict(HDR)
    if rng:
        h['Range'] = f'bytes={rng[0]}-{rng[1]}'
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as res:
        status = res.status
        chunks = []
        total = 0
        while total < maxbytes:
            if dl is not None and time.time() > dl:
                raise TimeoutError('task deadline')
            chunk = res.read(min(65536, maxbytes - total))
            if not chunk:
                break
            chunks.append(chunk)
            total += len(chunk)
        data = b''.join(chunks)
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
            st, data, cl, cr, ct = http_get(self.url, (0, 0), timeout=12, maxbytes=1)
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
            with z.open('xl/sharedStrings.xml') as fh:
                x = fh.read(2_500_000).decode('utf-8', 'ignore')
            for m in re.finditer(r'<si[^>]*>(.*?)</si>', x, re.S):
                txt = ''.join(re.findall(r'<t[^>]*>(.*?)</t>', m.group(1), re.S))
                txt = re.sub(r'<[^>]+>', '', txt)
                shared.append(txt)
        sheets = [n for n in names if re.match(r'xl/worksheets/sheet\d+\.xml$', n)]
        sheets.sort()
        if not sheets:
            return []
        best = []
        for sheet in sheets[:8]:
            with z.open(sheet) as fh:
                x = fh.read(300_000).decode('utf-8', 'ignore')
            rows = re.findall(r'<row\b[^>]*>(.*?)</row>', x, re.S)[:15]
            sheet_best = []
            for row_xml in rows:
                fields = []
                for c in re.finditer(r'<c\b([^>]*?)(?:/>|>(.*?)</c>)', row_xml, re.S):
                    attrs = c.group(1) or ''
                    body = c.group(2) or ''
                    tm = re.search(r'\bt="([^"]+)"', attrs)
                    typ = tm.group(1) if tm else ''
                    vm = re.search(r'<v>(.*?)</v>', body, re.S)
                    tval = re.search(r'<t[^>]*>(.*?)</t>', body, re.S)
                    val = ''
                    if typ == 's' and vm:
                        try:
                            val = shared[int(vm.group(1))]
                        except Exception:
                            val = ''
                    elif typ == 'inlineStr' and tval:
                        val = tval.group(1)
                    elif vm:
                        val = vm.group(1)
                    val = re.sub(r'<[^>]+>', '', val).strip()
                    if val:
                        fields.append(val)
                numeric = bool(fields) and all(re.fullmatch(r'[\d\s.,;:/+\-]+', f) for f in fields)
                if fields and not numeric and len(fields) > len(sheet_best):
                    sheet_best = fields
                if len(sheet_best) >= 2 and len(row_xml) > 2000:
                    break
            if len(sheet_best) > len(best):
                best = sheet_best
            if len(best) >= 2:
                break
        return norm_fields(best)


def ods_xml_schema(x):
    m = re.search(r'<table:table-row[^>]*>(.*?)</table:table-row>', x, re.S)
    if not m:
        return []
    fields = []
    for c in re.finditer(r'<table:table-cell[^>]*>(.*?)</table:table-cell>', m.group(1), re.S):
        txt = ''.join(re.findall(r'<(?:text:)?p[^>]*>(.*?)</(?:text:)?p>', c.group(1), re.S))
        txt = re.sub(r'<[^>]+>', '', txt).strip()
        if txt:
            fields.append(txt)
    return norm_fields(fields)


def ods_schema(fileobj):
    with zipfile.ZipFile(fileobj) as z:
        if 'content.xml' not in z.namelist():
            return []
        x = z.read('content.xml').decode('utf-8', 'ignore')
        return ods_xml_schema(x)


def mapinfo_schema(text):
    fields = []
    for line in text.splitlines()[:120]:
        s = line.strip()
        m = re.match(r'^([A-Za-z_][\w]{0,30})\s+(Char|Integer|SmallInt|LargeInt|Float|Decimal|Date|Time|Logical)\b', s, re.I)
        if m and m.group(1).lower() not in ('fields', 'columns'):
            fields.append(m.group(1))
    return norm_fields(fields)


def gpkg_schema(text):
    out = []
    for m in re.finditer(r'CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`\[]?([\w]+)["`\]]?\s*\((.*?)\)', text, re.S | re.I):
        body = m.group(2)
        fields = []
        depth = 0
        cur = ''
        parts = []
        for ch in body:
            if ch == '(':
                depth += 1
            elif ch == ')':
                depth -= 1
            if ch == ',' and depth == 0:
                parts.append(cur)
                cur = ''
            else:
                cur += ch
        parts.append(cur)
        for part in parts:
            part = part.strip()
            if not part or re.match(r'^(PRIMARY|UNIQUE|CONSTRAINT|FOREIGN|CHECK)\b', part, re.I):
                continue
            cm = re.match(r'^["`\[]?([^"`\]\s,()]+)["`\]]?\s+', part)
            if cm and not cm.group(1).upper().startswith(('GEOM', 'POINT', 'LINE', 'POLYGON', 'MULTI')):
                fields.append(cm.group(1))
        if len(fields) > len(out):
            out = fields
    return norm_fields(out)


def dbf_schema(b):
    if len(b) < 32:
        return []
    num = b[8] | (b[9] << 8)
    fields = []
    off = 32
    while off + 32 <= len(b) and len(fields) < num and 0 < num < 1000:
        raw = b[off:off + 11]
        name = raw.split(b'\x00')[0].decode('latin-1', 'ignore').strip()
        if name:
            fields.append(name)
        off += 32
    return norm_fields(fields)


def zip_schema(data_or_file, depth=0):
    z = zipfile.ZipFile(data_or_file)
    names = z.namelist()
    low = {n.lower(): n for n in names}
    if 'content.xml' in low:
        try:
            with z.open(low['content.xml']) as fh:
                x = fh.read(2_000_000).decode('utf-8', 'ignore')
            flds = ods_xml_schema(x)
            if flds:
                return flds
        except Exception:
            pass

    def rank(n):
        l = n.lower()
        if l.endswith('.dbf'):
            return 0
        if l.endswith('.csv'):
            return 1
        if l.endswith('.ods'):
            return 2
        if l.endswith('.xlsx'):
            return 3
        if l.endswith('.geojson') or l.endswith('.json'):
            return 4
        if l.endswith('.tab') or l.endswith('.mif'):
            return 5
        if l.endswith('.txt'):
            return 6
        if l.endswith('.zip'):
            return 7
        if l.endswith('.shp'):
            return 8
        return 9

    for n in sorted(names, key=rank):
        l = n.lower()
        try:
            info = z.getinfo(n)
            if l.endswith('.dbf'):
                need = 32 + 32 * 512
                with z.open(n) as fh:
                    b = fh.read(min(max(need, 4096), 65536))
                flds = dbf_schema(b)
                if flds:
                    return flds
            elif l.endswith('.csv'):
                with z.open(n) as fh:
                    b = fh.read(65536)
                flds = parse_csv_text(decode_first(b))
                if flds:
                    return flds
            elif l.endswith('.ods'):
                if info.file_size <= 8_000_000:
                    flds = ods_schema(io.BytesIO(z.read(n)))
                    if flds:
                        return flds
            elif l.endswith('.xlsx'):
                if info.file_size <= 8_000_000:
                    flds = xlsx_schema(io.BytesIO(z.read(n)))
                    if flds:
                        return flds
            elif l.endswith('.json') or l.endswith('.geojson'):
                with z.open(n) as fh:
                    b = fh.read(131072)
                flds = parse_json_schema(decode_first(b))
                if flds:
                    return flds
            elif l.endswith('.tab') or l.endswith('.mif'):
                with z.open(n) as fh:
                    b = fh.read(65536)
                flds = mapinfo_schema(decode_first(b))
                if flds:
                    return flds
            elif l.endswith('.txt'):
                with z.open(n) as fh:
                    b = fh.read(65536)
                flds = parse_csv_text(decode_first(b))
                if flds:
                    return flds
            elif l.endswith('.zip') and depth < 2 and info.file_size <= 8_000_000:
                flds = zip_schema(io.BytesIO(z.read(n)), depth + 1)
                if flds:
                    return flds
        except Exception:
            continue
    return []


def xls_schema(data):
    if data[:8] != b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1':
        return []
    try:
        ssz = 1 << struct.unpack_from('<H', data, 30)[0]
        mssz = 1 << struct.unpack_from('<H', data, 32)[0]
        nfat = struct.unpack_from('<I', data, 44)[0]
        dirstart = struct.unpack_from('<I', data, 48)[0]
        cutoff = struct.unpack_from('<I', data, 56)[0]
        minifat_start = struct.unpack_from('<I', data, 60)[0]
        difat_start = struct.unpack_from('<I', data, 68)[0]
        ndifat = struct.unpack_from('<I', data, 72)[0]
        difat = list(struct.unpack_from('<109I', data, 76))
        sec = difat_start
        cnt = 0
        while sec not in (0xFFFFFFFE, 0xFFFFFFFF) and cnt < ndifat + 5:
            off = 512 + sec * ssz
            if off + ssz > len(data):
                break
            arr = list(struct.unpack_from('<%dI' % (ssz // 4), data, off))
            difat.extend(arr[:-1])
            sec = arr[-1]
            cnt += 1
        fat = []
        for fs in difat[:nfat]:
            if fs >= 0xFFFFFFFA:
                continue
            off = 512 + fs * ssz
            if off + ssz <= len(data):
                fat.extend(struct.unpack_from('<%dI' % (ssz // 4), data, off))
        def chain(start):
            out = []
            s = start
            seen = set()
            while s not in (0xFFFFFFFE, 0xFFFFFFFF) and s < len(fat) and s not in seen:
                seen.add(s)
                out.append(s)
                s = fat[s]
            return out
        dirdata = b''.join(data[512 + s * ssz:512 + (s + 1) * ssz] for s in chain(dirstart))
        entries = []
        for i in range(0, len(dirdata), 128):
            e = dirdata[i:i + 128]
            if len(e) < 128:
                break
            nlen = struct.unpack_from('<H', e, 64)[0]
            name = e[:max(0, nlen - 2)].decode('utf-16le', 'ignore') if nlen >= 2 else ''
            typ = e[66]
            start = struct.unpack_from('<I', e, 116)[0]
            size = struct.unpack_from('<Q', e, 120)[0]
            entries.append((name, typ, start, size))
        roots = [e for e in entries if e[1] == 5]
        if not roots:
            return []
        root = roots[0]
        ministream = b''.join(data[512 + s * ssz:512 + (s + 1) * ssz] for s in chain(root[2]))
        minifat = []
        for s in chain(minifat_start):
            off = 512 + s * ssz
            if off + ssz <= len(data):
                minifat.extend(struct.unpack_from('<%dI' % (ssz // 4), data, off))
        def read_stream(start, size):
            if size < cutoff:
                out = b''
                s = start
                seen = set()
                while s not in (0xFFFFFFFE, 0xFFFFFFFF) and s < len(minifat) and s not in seen and len(out) < size:
                    seen.add(s)
                    off = s * mssz
                    out += ministream[off:off + mssz]
                    s = minifat[s]
                return out[:size]
            return b''.join(data[512 + s * ssz:512 + (s + 1) * ssz] for s in chain(start))[:size]
        wb = None
        for name, typ, start, size in entries:
            if typ == 2 and name in ('Workbook', 'Book'):
                wb = read_stream(start, size)
                break
        if not wb:
            return []
        recs = []
        pos = 0
        while pos + 4 <= len(wb):
            rid, rlen = struct.unpack_from('<HH', wb, pos)
            pos += 4
            recs.append((rid, wb[pos:pos + rlen]))
            pos += rlen
        sst = []
        for i, (rid, body) in enumerate(recs):
            if rid != 0x00FC:
                continue
            chunks = [body]
            j = i + 1
            while j < len(recs) and recs[j][0] == 0x003C:
                chunks.append(recs[j][1])
                j += 1
            data2 = b''.join(chunks)
            if len(data2) < 8:
                continue
            uniq = struct.unpack_from('<I', data2, 4)[0]
            off = 8
            for _ in range(min(uniq, 100000)):
                if off + 3 > len(data2):
                    break
                cch = struct.unpack_from('<H', data2, off)[0]
                off += 2
                flags = data2[off]
                off += 1
                rich = flags & 8
                far = flags & 4
                wide = flags & 1
                nrich = 0
                nfar = 0
                if rich:
                    if off + 2 > len(data2):
                        break
                    nrich = struct.unpack_from('<H', data2, off)[0]
                    off += 2
                if far:
                    if off + 4 > len(data2):
                        break
                    nfar = struct.unpack_from('<I', data2, off)[0]
                    off += 4
                nbytes = cch * (2 if wide else 1)
                raw = data2[off:off + nbytes]
                off += nbytes
                sst.append(raw.decode('utf-16le' if wide else 'latin-1', 'ignore'))
                off += nrich * 4 + nfar
        rows = {}
        for rid, body in recs:
            if rid == 0x00FD and len(body) >= 10:
                row, col, xf, idx = struct.unpack_from('<HHHI', body, 0)
                if idx < len(sst) and sst[idx].strip():
                    rows.setdefault(row, {})[col] = sst[idx]
            elif rid == 0x0204 and len(body) >= 8:
                row, col = struct.unpack_from('<HH', body, 0)
                cch = body[6]
                flags = body[7]
                if flags in (0, 1) and len(body) >= 8 + cch * (2 if flags == 1 else 1):
                    raw = body[8:8 + cch * (2 if flags == 1 else 1)]
                    v = raw.decode('utf-16le' if flags == 1 else 'latin-1', 'ignore')
                else:
                    v = body[8:].decode('latin-1', 'ignore')
                if v.strip():
                    rows.setdefault(row, {})[col] = v
        best = {}
        for r in sorted(rows)[:15]:
            if len(rows[r]) > len(best):
                best = rows[r]
            if len(best) >= 2 and r >= 5:
                break
        return norm_fields([best[c] for c in sorted(best)])
    except Exception:
        return []


def raw_schema(url, fmt, maxbytes=65536, timeout=10):
    fmt = (fmt or '').lower()
    ufmt = url_fmt(url)
    if ufmt in ('xlsx', 'ods', 'zip', 'shp', 'gpkg') and fmt not in ('xlsx', 'ods', 'zip', 'shp', 'gpkg'):
        fmt = ufmt
    st, data, cl, cr, ct = http_get(url, (0, maxbytes - 1), timeout=timeout, maxbytes=maxbytes)
    if not data:
        return [], 'empty', {'http_status': st}
    size = None
    try:
        if cr and '/' in cr:
            size = int(cr.split('/')[-1])
        elif cl and st == 206:
            size = int(cl)
    except Exception:
        pass
    if data[:2] == b'PK':
        size = None
        try:
            if cr and '/' in cr:
                size = int(cr.split('/')[-1])
            elif cl and st == 206:
                size = int(cl)
        except Exception:
            pass
        def container_schema(f):
            if fmt in ('xlsx', 'xls') or ufmt == 'xlsx':
                return xlsx_schema(f)
            if fmt == 'ods' or ufmt == 'ods':
                return ods_schema(f)
            return zip_schema(f)
        try:
            if size is not None and size <= 6_000_000:
                st2, full, cl2, cr2, ct2 = http_get(url, None, timeout=timeout + 10, maxbytes=size + 16)
                flds = container_schema(io.BytesIO(full))
                if flds:
                    return flds, 'download', {'http_status': st2, 'size': len(full)}
            rf = RemoteFile(url)
            if rf.size is not None:
                flds = container_schema(rf)
                if flds:
                    return flds, 'range-zip', {'http_status': st, 'size': rf.size}
            if size is not None and size <= 3_000_000:
                st2, full, cl2, cr2, ct2 = http_get(url, None, timeout=timeout + 8, maxbytes=size + 16)
                flds = container_schema(io.BytesIO(full))
                if flds:
                    return flds, 'download', {'http_status': st2, 'size': len(full)}
        except Exception as e:
            return [], 'zip_err:' + str(e)[:50], {'http_status': st}
        if fmt in ('xls', 'xlsx'):
            try:
                flds = xlsx_schema(io.BytesIO(data))
                if flds:
                    return flds, 'range-xlsx', {'http_status': st, 'bytes': len(data)}
            except Exception:
                pass
        return [], 'zip_nofields', {'http_status': st}
    if data[:16] == b'SQLite format 3\x00':
        b = data
        if len(b) >= maxbytes - 1:
            try:
                st2, b2, cl2, cr2, ct2 = http_get(url, (0, 262143), timeout=timeout, maxbytes=262144)
                if b2:
                    b = b2
            except Exception:
                pass
        flds = gpkg_schema(decode_first(b))
        if flds:
            return flds, 'range-gpkg', {'http_status': st, 'bytes': len(b)}
        return [], 'gpkg_nofields', {'http_status': st}
    if data[:2] == b'\x1f\x8b':
        try:
            dec = zlib.decompressobj(16 + zlib.MAX_WBITS)
            text = dec.decompress(data, 131072).decode('utf-8', 'ignore')
        except Exception:
            return [], 'gzip_err', {'http_status': st}
        return parse_csv_text(text), 'range', {'http_status': st, 'bytes': len(data)}
    if fmt == 'dbf' or ufmt == 'dbf':
        flds = dbf_schema(data)
        if flds:
            return flds, 'range-dbf', {'http_status': st, 'bytes': len(data)}
    if fmt == 'shp' or ufmt == 'shp':
        dbu = re.sub(r'\.shp(?=\?|$)', '.dbf', url, flags=re.I)
        if dbu != url:
            try:
                st2, b2, cl2, cr2, ct2 = http_get(dbu, (0, 65535), timeout=timeout, maxbytes=65536)
                flds = dbf_schema(b2)
                if flds:
                    return flds, 'range-dbf', {'http_status': st2, 'bytes': len(b2)}
            except Exception:
                pass
    if data[:4] == b'%PDF':
        return [], 'pdf', {'http_status': st}
    if b'<html' in data[:1000].lower() or b'<!doctype html' in data[:1000].lower():
        return [], 'html', {'http_status': st}
    text = decode_first(data)
    if fmt in ('mapinfo tab', 'tab', 'mapinfo mif', 'mif') or ufmt in ('mapinfo tab', 'mapinfo mif'):
        flds = mapinfo_schema(text)
        if flds:
            return flds, 'range', {'http_status': st, 'bytes': len(data)}
    if text.lstrip().startswith('SQLite format 3'):
        flds = gpkg_schema(text)
        if flds:
            return flds, 'range-gpkg', {'http_status': st, 'bytes': len(data)}
    if fmt in ('csv', 'csv/utf8', 'utf8', 'tsv', 'txt') or (fmt in ('zip', 'shp', '') and b',' in data[:200]):
        flds = parse_csv_text(text)
        if flds:
            return flds, 'range', {'http_status': st, 'bytes': len(data)}
    if fmt in ('json', 'geojson', 'ndjson', 'jsonl', 'url', 'web page', 'inconnu'):
        flds = parse_json_schema(text)
        if flds:
            return flds, 'range', {'http_status': st, 'bytes': len(data)}
    if fmt == 'xml':
        tags = re.findall(r'<([a-zA-Z_][\w:.-]*)[ >]', text[:8000])
        return norm_fields(tags[:30]), 'range', {'http_status': st, 'bytes': len(data)}
    if fmt == 'kml':
        return [], 'kml', {'http_status': st}
    if data[:8] == b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1':
        full = None
        if size is not None and size <= 3_000_000:
            try:
                st2, full, cl2, cr2, ct2 = http_get(url, None, timeout=timeout + 8, maxbytes=size + 16)
            except Exception:
                full = None
        if full is not None:
            flds = xls_schema(full)
            if flds:
                return flds, 'download-xls', {'http_status': st, 'size': len(full)}
        return [], 'xls_binary', {'http_status': st}
    flds = parse_csv_text(text)
    if flds:
        return flds, 'range', {'http_status': st, 'bytes': len(data)}
    return [], 'unparsed:' + fmt, {'http_status': st}



WFS_CACHE = {}
WFS_SKIP = {'geometry', 'geom', 'the_geom', 'shape', 'bbox', 'wkb_geometry'}


def wfs_parse_schema(text):
    fields = []
    for m in re.finditer(r'<(?:\w+:)?sequence[^>]*>(.*?)</(?:\w+:)?sequence>', text, re.S):
        for e in re.finditer(r'<(?:\w+:)?element\b[^>]*\bname="([^"]+)"', m.group(1)):
            name = e.group(1)
            if name.lower() not in WFS_SKIP:
                fields.append(name)
    if not fields:
        for e in re.finditer(r'<(?:\w+:)?element\b[^>]*\bname="([^"]+)"', text):
            name = e.group(1)
            if name.lower() not in WFS_SKIP and not name.endswith('Type') and 'Property' not in name:
                fields.append(name)
        if len(fields) > 1 and fields[0].lower() in ('featurecollection', 'featuremembers'):
            fields = fields[1:]
    return norm_fields(fields)


def wfs_set_param(url, key, val):
    parts = urllib.parse.urlsplit(url)
    q = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
    out = []
    found = False
    for k, v in q:
        if k.lower() == key.lower():
            if not found:
                out.append((k, val))
                found = True
        else:
            out.append((k, v))
    if not found:
        out.append((key, val))
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, urllib.parse.urlencode(out), parts.fragment))


def wfs_del_param(url, key):
    parts = urllib.parse.urlsplit(url)
    q = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
    q = [(k, v) for k, v in q if k.lower() != key.lower()]
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path,
                                    urllib.parse.urlencode(q), parts.fragment))


def wfs_schema(url, title='', strict=False):
    url = wfs_del_param(url, 'outputFormat')
    base = wfs_set_param(url, 'service', 'WFS')
    if 'version=' not in base.lower():
        base = wfs_set_param(base, 'version', '2.0.0')
    cap_key = base.lower()
    text = WFS_CACHE.get(cap_key)
    if text is None:
        try:
            cap_url = wfs_set_param(base, 'request', 'GetCapabilities')
            st, data, cl, cr, ct = http_get(cap_url, None, timeout=25, maxbytes=6_000_000)
            text = decode_first(data)
            WFS_CACHE[cap_key] = text
        except Exception:
            text = ''
    names = []
    titles = {}
    if text:
        for m in re.finditer(r'<(?:\w+:)?FeatureType\b[^>]*>(.*?)</(?:\w+:)?FeatureType>', text, re.S):
            blk = m.group(1)
            nm = re.search(r'<(?:\w+:)?Name>([^<]+)<', blk)
            if not nm:
                continue
            name = nm.group(1).strip()
            ti = re.search(r'<(?:\w+:)?Title>([^<]+)<', blk)
            names.append(name)
            titles[name] = ti.group(1).strip() if ti else ''
    q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query, keep_blank_values=True)
    explicit = None
    for k in ('typeName', 'typeNames', 'typename', 'typenames', 'layers', 'layer'):
        for kk, vv in q.items():
            if kk.lower() == k.lower() and vv:
                explicit = vv[0].split(',')[0].strip()
                break
        if explicit:
            break
    candidates = []
    if explicit:
        candidates = [explicit]
    elif names:
        if len(names) == 1:
            candidates = names[:1]
        else:
            tt = set(re.findall(r'[a-z0-9]+', clean_text(title)))
            scored = []
            for n in names:
                nt = set(re.findall(r'[a-z0-9]+', clean_text(n + ' ' + titles.get(n, ''))))
                sc = len(tt & nt) / max(1, len(nt))
                scored.append((sc, len(n), n))
            scored.sort(reverse=True)
            thr = 0.34 if strict else 0.0
            if scored and scored[0][0] > thr:
                candidates = [scored[0][2]]
                if len(scored) > 1 and scored[1][0] == scored[0][0]:
                    candidates.append(scored[1][2])
    if not strict:
        parts = urllib.parse.urlsplit(url)
        segs = [s for s in parts.path.split('/') if s]
        if segs and segs[-1].lower() in ('ows', 'wfs', 'wfsserver'):
            segs = segs[:-1]
        if segs:
            candidates.append(segs[-1])
        candidates.append('')
    seen = set()
    last_reason = 'wfs-empty'
    for name in candidates[:3]:
        if name in seen:
            continue
        seen.add(name)
        for key in ('typeNames', 'typeName'):
            u = wfs_set_param(base, 'request', 'DescribeFeatureType')
            if name:
                u = wfs_set_param(u, key, name)
            try:
                st, data, cl, cr, ct = http_get(u, None, timeout=20, maxbytes=1_500_000)
                txt = decode_first(data)
                if 'ExceptionReport' in txt or '<Exception' in txt:
                    last_reason = 'wfs-exception'
                    continue
                flds = wfs_parse_schema(txt)
                if not flds and txt.lstrip().startswith('{'):
                    try:
                        jj = json.loads(txt)
                        rawf = []
                        for ft in jj.get('featureTypes') or []:
                            for pr in ft.get('properties') or []:
                                nm = pr.get('name')
                                if nm and nm.lower() not in WFS_SKIP:
                                    rawf.append(nm)
                        flds = norm_fields(rawf)
                    except Exception:
                        flds = []
                if flds:
                    return flds
            except Exception as e:
                last_reason = 'wfs-' + type(e).__name__ + ':' + str(e)[:50]
        if name:
            break
    if last_reason == 'wfs-empty' and not text:
        last_reason = 'wfs-error'
    return []


ODS_API_RE = re.compile(r'/api/explore/v\d+(?:\.\d+)?/catalog/datasets/([^/?#]+)')
ODS_PAGE_RE = re.compile(r'/explore/dataset/([^/?#]+)')


def ods_parts(url):
    m = ODS_API_RE.search(url or '') or ODS_PAGE_RE.search(url or '')
    if not m:
        return None, None
    host = urllib.parse.urlparse(url).netloc
    return host, urllib.parse.unquote(m.group(1))


def ods_api_schema(host, dsid, timeout=20):
    for scheme in ('https', 'http'):
        for ver in ('v2.1', 'v2.0'):
            u = f'{scheme}://{host}/api/explore/{ver}/catalog/datasets/{urllib.parse.quote(dsid, safe="")}'
            try:
                st, data, cl, cr, ct = http_get(u, None, timeout=timeout, maxbytes=1_500_000)
                if st != 200 or not data:
                    continue
                j = json.loads(data.decode('utf-8', 'ignore'))
                flds = []
                for f in j.get('fields') or []:
                    if isinstance(f, dict):
                        nm = f.get('name') or f.get('label')
                        if nm:
                            flds.append(nm)
                flds = norm_fields(flds)
                if flds:
                    return flds, 'ods-api'
            except Exception:
                continue
    return [], 'ods-empty'


def arcgis_schema(url, timeout=20):
    base = url.split('?')[0].rstrip('/')
    if 'WMSServer' in base or '/wms' in base.lower():
        return [], 'arcgis-skip'
    targets = [base]
    if base.lower().endswith('/mapserver'):
        targets.append(re.sub(r'/MapServer$', '/FeatureServer', base, flags=re.I))
    if base.endswith('/1') or base.endswith('/0'):
        pass
    if re.search(r'/(MapServer|FeatureServer)$', base, re.I):
        try:
            st, data, cl, cr, ct = http_get(base + '?f=json', None, timeout=timeout, maxbytes=2_000_000)
            j = json.loads(data.decode('utf-8', 'ignore'))
            layers = j.get('layers') or j.get('tables') or []
            if layers:
                for ly in layers[:2]:
                    lid = ly.get('id')
                    if lid is not None:
                        targets.insert(0, base + '/' + str(lid))
        except Exception:
            pass
    for t in targets[:3]:
        try:
            st, data, cl, cr, ct = http_get(t + '?f=json', None, timeout=timeout, maxbytes=2_000_000)
            j = json.loads(data.decode('utf-8', 'ignore'))
            flds = []
            for f in j.get('fields') or []:
                if isinstance(f, dict) and f.get('name'):
                    flds.append(f['name'])
            flds = norm_fields(flds)
            if flds:
                return flds, 'arcgis-rest'
        except Exception:
            continue
    return [], 'arcgis-empty'


def atom_schema(url, timeout=25):
    u = url
    if 'dataType=' not in u:
        u += ('&' if '?' in u else '?') + 'dataType=dataset'
    try:
        st, data, cl, cr, ct = http_get(u, None, timeout=timeout, maxbytes=8_000_000)
        if not data or data[:2] != b'PK':
            return [], 'atom-notzip'
        flds = zip_schema(io.BytesIO(data))
        if flds:
            return flds, 'atom-zip'
        # Archive Atom sans données : le XML ISO peut renvoyer vers un WFS
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
            for n in z.namelist()[:4]:
                if n.lower().endswith('.xml'):
                    x = z.read(n).decode('utf-8', 'ignore')
                    for m in re.finditer(r'https?://[^<\s"]+', x):
                        cu = m.group(0)
                        if 'service=WFS' in cu or 'REQUEST=GetCapabilities' in cu:
                            if 'wfs' in cu.lower():
                                h = wfs_schema(cu)
                                if h:
                                    return h, 'atom-xml-wfs'
        except Exception:
            pass
        return [], 'atom-metadata'
    except Exception as e:
        return [], 'atom-' + type(e).__name__


WFS_MIRRORS = {
    'Office Français de la Biodiversité': (
        'https://wxs.ofb.fr/geoserver/ows?service=WFS&version=2.0.0&request=GetCapabilities',
        'https://wxs.ofb.fr/geoserver/ows'),
    'GéoGuyane': (
        'https://datacarto.geoguyane.fr/wfs?service=WFS&version=2.0.0&request=GetCapabilities',
        'https://datacarto.geoguyane.fr/wfs'),
}
WFS_LAYERS = {}


def wfs_load_layers(caps_url, timeout=35):
    if caps_url in WFS_LAYERS:
        return WFS_LAYERS[caps_url]
    layers = []
    try:
        st, data, cl, cr, ct = http_get(caps_url, None, timeout=timeout, maxbytes=6_000_000)
        text = decode_first(data)
        for m in re.finditer(r'<(?:\w+:)?FeatureType\b[^>]*>(.*?)</(?:\w+:)?FeatureType>', text, re.S):
            blk = m.group(1)
            nm = re.search(r'<(?:\w+:)?Name>([^<]+)<', blk)
            if not nm:
                continue
            ti = re.search(r'<(?:\w+:)?Title>([^<]+)<', blk)
            name = nm.group(1).strip()
            title = ti.group(1).strip() if ti else ''
            toks = set(re.findall(r'[a-z0-9]+', clean_text(name + ' ' + title)))
            toks -= {'de', 'du', 'des', 'la', 'le', 'les', 'd', 'l', 'et', 'en', 'pour', 'par', 'sur', 'dans', 'a', 'au', 'aux', 'un', 'une', 'france', 'donnees', 'jeu', 'jeux', 'open', 'data'}
            layers.append((name, title, toks))
    except Exception:
        pass
    WFS_LAYERS[caps_url] = layers
    return layers


def wfs_describe_type(base_url, name, timeout=20):
    for key in ('typeNames', 'typeName'):
        u = wfs_set_param(base_url, 'service', 'WFS')
        if 'version=' not in u.lower():
            u = wfs_set_param(u, 'version', '2.0.0')
        u = wfs_set_param(u, 'request', 'DescribeFeatureType')
        u = wfs_set_param(u, key, name)
        try:
            st, data, cl, cr, ct = http_get(u, None, timeout=timeout, maxbytes=1_500_000)
            txt = decode_first(data)
            if 'ExceptionReport' in txt or '<Exception' in txt:
                continue
            flds = wfs_parse_schema(txt)
            if flds:
                return flds
        except Exception:
            continue
    return []


def wfs_mirror_schema(org, title, timeout=20):
    cfg = WFS_MIRRORS.get(org or '')
    if not cfg:
        return []
    layers = wfs_load_layers(cfg[0])
    if not layers:
        return []
    dt = set(re.findall(r'[a-z0-9]+', clean_text(title or '')))
    dt -= {'de', 'du', 'des', 'la', 'le', 'les', 'd', 'l', 'et', 'en', 'pour', 'par', 'sur', 'dans', 'a', 'au', 'aux', 'un', 'une', 'france', 'donnees', 'jeu', 'jeux', 'open', 'data'}
    if not dt:
        return []
    scored = []
    for name, ltitle, lt in layers:
        inter = len(dt & lt)
        if not inter:
            continue
        j = inter / max(1, len(dt | lt))
        if j >= 0.45 or (dt <= lt and len(dt) >= 3) or (lt <= dt and len(lt) >= 3):
            scored.append((j, len(dt & lt) / max(1, len(dt)), name))
    if not scored:
        return []
    scored.sort(reverse=True)
    j, cov, name = scored[0]
    if j < 0.45 and cov < 0.7:
        return []
    return wfs_describe_type(cfg[1], name, timeout=timeout)


def ogc_features_schema(url, timeout=15):
    base = url.split('?')[0].rstrip('/')
    base = re.sub(r'/items$', '', base)
    targets = [base + '/items?limit=1&f=json', base + '?f=json']
    for u in targets:
        try:
            st, data, cl, cr, ct = http_get(u, None, timeout=timeout, maxbytes=500000)
            j = json.loads(data.decode('utf-8', 'ignore'))
            props = None
            feats = j.get('features') or []
            if feats and isinstance(feats[0], dict):
                props = feats[0].get('properties')
                if props is None and isinstance(feats[0].get('geometry'), dict):
                    props = {k: v for k, v in feats[0].items() if k not in ('type', 'id', 'geometry', 'bbox')}
            if props is None and isinstance(j.get('featureType'), dict):
                props = j['featureType'].get('properties')
            if props is None and isinstance(j.get('properties'), dict):
                props = j.get('properties')
            if props is None and j.get('type') == 'FeatureCollection':
                props = {}
            if props is not None:
                flds = norm_fields(list(props.keys()))
                if flds:
                    return flds, 'ogc-features'
        except Exception:
            continue
    return [], 'ogc-features-empty'


def page_schema(url, timeout=15):
    try:
        st, data, cl, cr, ct = http_get(url, None, timeout=timeout, maxbytes=400000)
        text = decode_first(data)
    except Exception as e:
        return [], 'page-' + type(e).__name__
    if data[:2] == b'PK' or data[:16] == b'SQLite format 3\x00' or data[:2] == b'\x1f\x8b':
        try:
            flds, meth, meta = raw_schema(url, url_fmt(url), timeout=timeout)
            if flds:
                return flds, 'page-' + meth
        except Exception:
            pass
    host = urllib.parse.urlparse(url).netloc
    seen = set()
    for m in re.finditer(r'/explore/dataset/([^/?#"\']+)', text):
        dsid = urllib.parse.unquote(m.group(1))
        if (host, dsid) in seen:
            continue
        seen.add((host, dsid))
        flds, meth = ods_api_schema(host, dsid, timeout=timeout)
        if flds:
            return flds, 'page-ods'
        if len(seen) >= 2:
            break
    links = []
    for m in re.finditer(r'href=["\']([^"\']+)["\']', text, re.I):
        u = m.group(1)
        if u.startswith('/'):
            u = urllib.parse.urljoin(url, u)
        if u.startswith('http') and re.search(r'\.(csv|json|geojson|zip|xlsx|ods|gpkg|tab)(\?|$)', u, re.I):
            if u not in links:
                links.append(u)
    for u in links[:3]:
        try:
            fmt = url_fmt(u)
            flds, meth, meta = raw_schema(u, fmt, timeout=timeout)
            if flds:
                return flds, 'page-' + meth
        except Exception:
            continue
    if not re.search(r'<(?:!doctype\s+html|html)\b', text[:1000], re.I):
        try:
            flds, meth, meta = raw_schema(url, url_fmt(url), timeout=timeout)
            if flds:
                return flds, 'page-' + meth
        except Exception:
            pass
    return [], 'page-empty'


def pick_candidates(d):
    rs = []
    seen = set()
    for r in d['res']:
        u = r.get('url') or ''
        if not u:
            continue
        f = (r.get('format') or '').lower()
        uf = url_fmt(u)
        if r.get('ex', {}).get('analysis:parsing:parquet_url'):
            key = ('profile', u)
            if key not in seen:
                seen.add(key)
                rs.append((0, r, 'profile'))
        if 'atomArchive/GetResource' in u:
            key = ('atom', u)
            if key not in seen:
                seen.add(key)
                rs.append((19, r, 'atom'))
            continue
        host, odsid = ods_parts(u)
        if odsid:
            key = ('ods', host, odsid)
            if key not in seen:
                seen.add(key)
                rs.append((0, r, 'ods'))
            continue
        if ('/MapServer' in u or '/FeatureServer' in u) and 'WMSServer' not in u:
            key = ('arcgis', u)
            if key not in seen:
                seen.add(key)
                rs.append((1, r, 'arcgis'))
            continue
        path = urllib.parse.urlparse(u).path.lower()
        is_wms = f in ('wms', 'ogc:wms')
        is_ows_like = bool(re.search(r'/(geoserver|ows|wfs)(/|$)', path)) or 'service=wms' in u.lower()
        if is_wms or (is_ows_like and f in ('', 'web page', 'html', 'url', 'inconnu')):
            wu = u
            if '/geoserver/' in path:
                parts_u = urllib.parse.urlsplit(u)
                np = re.sub(r'/wms/?$', '/wfs', parts_u.path, flags=re.I)
                wu = urllib.parse.urlunsplit((parts_u.scheme, parts_u.netloc, np,
                                              parts_u.query, parts_u.fragment))
            key = ('wfs', wu)
            if key not in seen:
                seen.add(key)
                rr = dict(r)
                rr['url'] = wu
                rr['_wfs_strict'] = True
                rs.append((6 if is_wms else 8, rr, 'wfs'))
        if f in ('wfs', 'ogc:wfs') or 'service=wfs' in u.lower():
            key = ('wfs', u)
            if key not in seen:
                seen.add(key)
                rs.append((3, r, 'wfs'))
            continue
        if f == 'ogc api features' or '/ogc/features/' in u.lower():
            key = ('ogcapi', u)
            if key not in seen:
                seen.add(key)
                rs.append((1, r, 'ogcapi'))
            continue
        if f in DIRECT or uf in DIRECT or f in ('geoparquet', 'parquet'):
            rf = f if f in PREF else uf
            if rf == 'geoparquet':
                rf = 'parquet'
            key = ('raw', u)
            if key not in seen:
                seen.add(key)
                rs.append((PREF.get(rf, 9) + 1, r, 'raw'))
            continue
        if f in ('web page', 'html', 'url', 'inconnu', '') or uf == 'html':
            key = ('page', u)
            if key not in seen:
                seen.add(key)
                rs.append((9, r, 'page'))
    rs.sort(key=lambda x: (x[0], len(x[1].get('url') or '')))
    return rs[:8]


def extract_dataset(d, skip_profile=False, deadline_sec=20):
    DEADLINE.t = time.time() + deadline_sec
    cands = pick_candidates(d)
    if not cands:
        for r in d['res']:
            s = r.get('schema') or {}
            if isinstance(s, dict) and s.get('name'):
                return {'id': d['id'], 'method': 'scdl', 'format': r.get('format'),
                        'status': 'scdl_fallback', 'header': [], 'schema_name': s['name']}
        if (d.get('org') or '') in WFS_MIRRORS:
            try:
                hdr = wfs_mirror_schema(d.get('org'), d.get('title') or '')
                if hdr:
                    return {'id': d['id'], 'method': 'wfs-mirror', 'format': 'wfs',
                            'status': 'ok', 'header': hdr}
            except Exception:
                pass
        return {'id': d['id'], 'method': 'none', 'status': 'no_content_resource',
                'header': [], 'nres': len(d['res'])}
    reasons = []
    for pri, r, kind in cands:
        rid = r.get('id')
        fmt = (r.get('format') or '').lower()
        url = r.get('url') or ''
        uf = url_fmt(url)
        if kind == 'profile':
            if skip_profile:
                continue
            try:
                st, data, cl, cr, ct = http_get(
                    f'https://tabular-api.data.gouv.fr/api/resources/{rid}/profile/',
                    None, timeout=15, maxbytes=300000)
                j = json.loads(data.decode('utf-8', 'ignore'))
                hdr = norm_fields(j.get('profile', {}).get('header') or j.get('header') or [])
                if hdr:
                    return {'id': d['id'], 'method': 'tabular-profile', 'resource': rid,
                            'format': fmt, 'status': 'ok', 'header': hdr}
                reasons.append('profile-empty')
            except Exception as e:
                reasons.append('profile-' + type(e).__name__ + ':' + str(e)[:30])
            continue
        if kind == 'ods':
            host, dsid = ods_parts(url)
            hdr, meth = ods_api_schema(host, dsid)
            if hdr:
                return {'id': d['id'], 'method': meth, 'resource': rid,
                        'format': fmt, 'status': 'ok', 'header': hdr}
            reasons.append(meth)
            continue
        if kind == 'arcgis':
            hdr, meth = arcgis_schema(url)
            if hdr:
                return {'id': d['id'], 'method': meth, 'resource': rid,
                        'format': fmt, 'status': 'ok', 'header': hdr}
            reasons.append(meth)
            continue
        if kind == 'atom':
            hdr, meth = atom_schema(url)
            if hdr:
                return {'id': d['id'], 'method': meth, 'resource': rid,
                        'format': fmt or 'atom', 'status': 'ok', 'header': hdr}
            reasons.append(meth)
            continue
        if kind == 'wfs':
            try:
                hdr = wfs_schema(url, d.get('title') or '', strict=bool(r.get('_wfs_strict')))
                if hdr:
                    return {'id': d['id'], 'method': 'wfs-dft', 'resource': rid,
                            'format': 'wfs', 'status': 'ok', 'header': hdr}
                reasons.append('wfs-empty')
            except Exception as e:
                reasons.append('wfs-' + type(e).__name__ + ':' + str(e)[:30])
            continue
        if kind == 'ogcapi':
            hdr, meth = ogc_features_schema(url)
            if hdr:
                return {'id': d['id'], 'method': meth, 'resource': rid,
                        'format': fmt, 'status': 'ok', 'header': hdr}
            reasons.append(meth)
            continue
        if kind == 'page':
            hdr, meth = page_schema(url)
            if hdr:
                return {'id': d['id'], 'method': meth, 'resource': rid,
                        'format': fmt, 'status': 'ok', 'header': hdr}
            reasons.append(meth)
            continue
        try:
            rf = fmt if fmt in PREF else uf
            hdr, meth, meta = raw_schema(url, rf, timeout=15)
            if hdr:
                return {'id': d['id'], 'method': meth, 'resource': rid,
                        'format': fmt or rf, 'status': 'ok', 'header': hdr, **meta}
            reasons.append(meth)
        except Exception as e:
            reasons.append(type(e).__name__ + ':' + str(e)[:40])
    for r in d['res']:
        s = r.get('schema') or {}
        if isinstance(s, dict) and s.get('name'):
            return {'id': d['id'], 'method': 'scdl', 'format': r.get('format'),
                    'status': 'scdl_fallback', 'header': [], 'schema_name': s['name'],
                    'reasons': reasons[:3]}
    if (d.get('org') or '') in WFS_MIRRORS:
        try:
            hdr = wfs_mirror_schema(d.get('org'), d.get('title') or '')
            if hdr:
                return {'id': d['id'], 'method': 'wfs-mirror', 'format': 'wfs',
                        'status': 'ok', 'header': hdr}
        except Exception:
            pass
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


def run_complete(catalog_path, existing_path, out_path, limit=None, workers=64, only_ids=None):
    catalog = [json.loads(l) for l in open(catalog_path, encoding='utf-8')]
    existing = {}
    for line in open(existing_path, encoding='utf-8'):
        r = json.loads(line)
        existing[r['id']] = r
    wanted = set(only_ids) if only_ids else None
    todo = []
    for d in catalog:
        old = existing.get(d['id'])
        if old and old.get('status') in ('ok', 'scdl_fallback', 'attached'):
            continue
        if wanted is not None and d['id'] not in wanted:
            continue
        todo.append(d)
    if limit:
        todo = todo[:limit]
    part_path = out_path + '.part'
    new = dict(existing)
    done_before = 0
    if has_flag('resume') and os.path.exists(part_path):
        for line in open(part_path, encoding='utf-8'):
            try:
                r = json.loads(line)
            except Exception:
                continue
            new[r['id']] = r
            done_before += 1
        todo = [d for d in todo if not new.get(d['id'], {}).get('completed')]
    else:
        if os.path.exists(part_path):
            os.remove(part_path)
    print(f'complete: {len(todo)} fiches a retenter sur {len(catalog)} (deja {done_before})', flush=True)
    t0 = time.time()
    stats = collections.Counter()
    methods = collections.Counter()
    formats = collections.Counter()
    errs = collections.Counter()
    totalbytes = 0
    done = 0
    part_out = open(part_path, 'a' if done_before else 'w', encoding='utf-8')
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futs = {pool.submit(extract_dataset, d, True): d for d in todo}
        for f in as_completed(futs):
            d = futs[f]
            try:
                r = f.result()
            except Exception as e:
                r = {'id': d['id'], 'method': 'crash', 'status': 'unread', 'header': [],
                     'reasons': [type(e).__name__ + ':' + str(e)[:60]]}
            r['completed'] = True
            new[d['id']] = r
            part_out.write(json.dumps(r, ensure_ascii=False) + '\n')
            part_out.flush()
            done += 1
            stats[r['status']] += 1
            methods[r['method']] += 1
            formats[r.get('format') or ''] += 1
            if r['status'] not in ('ok', 'scdl_fallback'):
                for x in (r.get('reasons') or [r.get('status')]):
                    errs[str(x).split(':')[0]] += 1
            if r.get('bytes'):
                totalbytes += r['bytes']
            if done % 500 == 0:
                print(f'{done}/{len(todo)} {time.time() - t0:.1f}s status={dict(stats)}', flush=True)
    part_out.close()
    ordered = [new[d['id']] for d in catalog if d['id'] in new]
    catalog_ids = {d['id'] for d in catalog}
    for r in existing.values():
        if r['id'] not in catalog_ids:
            ordered.append(r)
    with open(out_path, 'w', encoding='utf-8') as out:
        for r in ordered:
            out.write(json.dumps(r, ensure_ascii=False) + '\n')
    print('DONE complete', len(todo), 'in', round(time.time() - t0, 1), 's', flush=True)
    print('status', stats, flush=True)
    print('methods', methods, flush=True)
    print('formats', formats.most_common(20), flush=True)
    print('errors', errs.most_common(25), flush=True)
    print('total range bytes', totalbytes, flush=True)


def fetch_details(catalog_path, existing_path, out_path, workers=48):
    catalog = [json.loads(l) for l in open(catalog_path, encoding='utf-8')]
    existing = {}
    for line in open(existing_path, encoding='utf-8'):
        r = json.loads(line)
        existing[r['id']] = r
    todo = [d for d in catalog if existing.get(d['id'], {}).get('status') not in ('ok', 'scdl_fallback', 'attached')]
    print(f'details: {len(todo)} fiches a interroger', flush=True)

    def get(d):
        try:
            st, data, cl, cr, ct = http_get(
                f'https://www.data.gouv.fr/api/1/datasets/{d["id"]}/', None, timeout=20, maxbytes=2_000_000)
            j = json.loads(data.decode('utf-8', 'ignore'))
            return {
                'id': d['id'], 'description': (j.get('description') or '')[:6000],
                'description_short': (j.get('description_short') or '')[:2000],
                'extras': j.get('extras') or {}, 'schema': j.get('schema'),
                'harvest': j.get('harvest') or {},
                'resource_count': len(j.get('resources') or []),
                'resources': [
                    {'id': r.get('id'), 'title': r.get('title'), 'format': (r.get('format') or '').lower(),
                     'url': r.get('url'), 'filesize': r.get('filesize'), 'schema': r.get('schema'),
                     'ex': {k: v for k, v in (r.get('extras') or {}).items()
                            if k in ('analysis:parsing:parquet_url', 'analysis:mime-type', 'analysis:content-length')}}
                    for r in (j.get('resources') or [])
                ],
            }
        except Exception as e:
            return {'id': d['id'], 'error': type(e).__name__ + ':' + str(e)[:80]}

    out = open(out_path, 'w', encoding='utf-8')
    t0 = time.time()
    done = 0
    errs = 0
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futs = [pool.submit(get, d) for d in todo]
        for f in as_completed(futs):
            r = f.result()
            if 'error' in r:
                errs += 1
            out.write(json.dumps(r, ensure_ascii=False) + '\n')
            done += 1
            if done % 1000 == 0:
                print(f'details {done}/{len(todo)} {time.time() - t0:.1f}s errs={errs}', flush=True)
    out.close()
    print('DONE details', len(todo), 'in', round(time.time() - t0, 1), 's', 'errs', errs, flush=True)


FIELD_HEAD = re.compile(r'(?i)(?:les\s+)?(?:champs?|colonnes?|attributs?|variables?)\s*(?:sont|disponibles|utilis[ée]s)?\s*[:\-]\s*')
FIELD_LINE = re.compile(r'^\s*(?:[-*•]|\d+[.)])?\s*(?:\|\s*)?([A-Za-z_][\w\.\-]{1,45})\s*(?:\([^)]{0,40}\))?\s*[:=\|]')
FIELD_BULLET = re.compile(r'^\s*[-*•]\s*([A-Za-z_][\w\.\-]{1,45})\b')
FIELD_STOP = {'source', 'sources', 'plus', 'voir', 'lien', 'http', 'https', 'donnees',
              'information', 'remarque', 'exemple', 'note', 'format', 'fichier', 'jeu', 'jeux'}


def description_fields(txt):
    txt = txt or ''
    for m in FIELD_HEAD.finditer(txt):
        seg = txt[m.end():m.end() + 4500]
        flds = []
        for line in seg.splitlines()[:100]:
            s = line.strip()
            if not s:
                continue
            mm = FIELD_LINE.match(line) or FIELD_BULLET.match(line)
            if mm:
                w = mm.group(1)
                if w.lower() not in FIELD_STOP:
                    flds.append(w)
        # liste inline apres les deux-points
        first = next((l.strip() for l in seg.splitlines() if l.strip()), '')
        if len(flds) < 2 and ',' in first:
            parts = [re.sub(r'\([^)]*\)', '', p).strip() for p in first.split(',')]
            if len(parts) >= 2 and all(re.fullmatch(r'[A-Za-z_][\w\.\-]{1,40}', p) for p in parts[:20]):
                flds.extend(parts)
        flds = norm_fields(flds)
        if len(flds) >= 2:
            return flds
    return []


def run_attach(catalog_path, existing_path, out_path, details_path=None, geo_dir='/tmp/dg'):
    catalog = [json.loads(l) for l in open(catalog_path, encoding='utf-8')]
    existing = {}
    for line in open(existing_path, encoding='utf-8'):
        r = json.loads(line)
        existing[r['id']] = r
    geo = load_geo(geo_dir)
    details = {}
    if details_path and os.path.exists(details_path):
        for line in open(details_path, encoding='utf-8'):
            r = json.loads(line)
            details[r['id']] = r
    cat_by_id = {d['id']: d for d in catalog}
    # indexes of directly read schemas
    org_subj = collections.defaultdict(list)
    org_tok = collections.defaultdict(list)
    subj_schema = collections.defaultdict(collections.Counter)
    schema_of = {}
    for d in catalog:
        r = existing.get(d['id'])
        if not r or r.get('status') != 'ok' or not r.get('header'):
            continue
        hdr = r['header']
        sk = '|'.join(sorted(semantic_fields(hdr)))
        org = clean_text(d.get('org') or '')
        subj = subject_key(d['title'], geo, d.get('org') or '')
        org_subj[(org, subj)].append((d['id'], sk, hdr))
        org_tok[org].append((d['id'], set(subj.split()), sk, hdr))
        subj_schema[subj][sk] += 1
        schema_of[sk] = hdr
    added = 0
    out_rows = []
    for d in catalog:
        r = existing.get(d['id'])
        if not r:
            continue
        if r.get('status') in ('ok', 'scdl_fallback'):
            out_rows.append(r)
            continue
        title = d.get('title') or ''
        org = clean_text(d.get('org') or '')
        subj = subject_key(title, geo, d.get('org') or '')
        hdr = None
        meth = None
        src = None
        cand = org_subj.get((org, subj)) if org else None
        if cand:
            cnt = collections.Counter(c[1] for c in cand)
            sk, n = cnt.most_common(1)[0]
            if n == len(cand) or n / len(cand) >= 0.8:
                hdr = schema_of[sk]
                meth = 'attach-same-org-subject'
                src = [c[0] for c in cand if c[1] == sk][:3]
        if hdr is None and org and org_tok.get(org):
            dt = set(subj.split())
            best = None
            for rid, tt, sk, h in org_tok[org]:
                if not dt or not tt:
                    continue
                inter = len(dt & tt)
                if not inter:
                    continue
                j = inter / len(dt | tt)
                if j >= 0.7 and (best is None or j > best[0]):
                    best = (j, rid, sk, h)
            if best:
                hdr = best[3]
                meth = 'attach-same-org-title'
                src = [best[1]]
        if hdr is None and subj_schema.get(subj):
            cnt = subj_schema[subj]
            sk, n = cnt.most_common(1)[0]
            if sum(cnt.values()) == n:
                hdr = schema_of[sk]
                meth = 'attach-same-subject-unique'
                src = []
        if hdr is None and d['id'] in details:
            dj = details[d['id']]
            flds = description_fields((dj.get('description') or '') + '\n' + (dj.get('description_short') or ''))
            if flds:
                hdr = flds
                meth = 'description-fields'
                src = ['data.gouv:description']
        if hdr is not None:
            nr = dict(r)
            nr['original_status'] = r.get('status')
            nr['status'] = 'attached'
            nr['method'] = meth
            nr['header'] = hdr
            nr['attach_source'] = src
            nr['reasons'] = r.get('reasons') or []
            out_rows.append(nr)
            added += 1
        else:
            out_rows.append(r)
    with open(out_path, 'w', encoding='utf-8') as f:
        for r in out_rows:
            f.write(json.dumps(r, ensure_ascii=False) + '\n')
    print('attached', added, '->', out_path, flush=True)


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
        direct = status == 'ok' and bool(header)
        read = status in ('ok', 'attached') and bool(header)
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
            'weak': weak, 'group': group, 'read': read, 'direct_read': direct, 'status': status,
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
    methods = collections.Counter(r['method'] for r in recs if r['status'] in ('ok', 'attached'))
    formats = collections.Counter(r['format'] or '(absent)' for r in recs if r['status'] == 'ok')
    direct_ok = status_counts.get('ok', 0)
    attached_n = status_counts.get('attached', 0)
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
        read_n = sum(1 for m in c['members'] if m.get('direct_read'))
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
            'headers_ok': direct_ok,
            'headers_rate': round(direct_ok / total * 100, 2),
            'attached': attached_n,
            'schema_known': direct_ok + attached_n,
            'schema_known_rate': round((direct_ok + attached_n) / total * 100, 2),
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


def export_unread(catalog, schemas, out_path):
    by_id = {r['id']: r for r in schemas}
    with open(out_path, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['id', 'titre', 'organisation', 'statut', 'raison', 'formats', 'urls'])
        n = 0
        for d in catalog:
            r = by_id.get(d['id']) or {}
            st = r.get('status') or 'absent'
            if st == 'ok':
                continue
            raisons = []
            if st == 'attached':
                raisons.append('non lue directement; schema rattache par ' + str(r.get('method') or ''))
                if r.get('original_status') and r.get('original_status') != 'attached':
                    raisons.append('statut initial ' + str(r.get('original_status')))
                for x in (r.get('reasons') or [])[:3]:
                    if x:
                        raisons.append(str(x))
            elif st == 'scdl_fallback':
                raisons.append('repli SCDL sans en-tete lu')
            elif st == 'no_content_resource':
                if not d.get('res'):
                    raisons = ['aucune ressource dans la fiche']
                else:
                    fm = ','.join(sorted(set(str(x.get('format') or '') for x in d.get('res') or [])))
                    raisons = ['aucune ressource tabulaire lisible (' + fm + ')']
                    for x in (r.get('reasons') or [])[:3]:
                        if x and x != 'no_content_resource':
                            raisons.append(str(x))
            else:
                for x in (r.get('reasons') or [])[:5]:
                    if x:
                        raisons.append(str(x))
                if not raisons:
                    raisons.append(st)
            fmts = ','.join(sorted(set(str(x.get('format') or '') for x in d.get('res') or [])))
            urls = ' | '.join((x.get('url') or '') for x in (d.get('res') or [])[:4])
            w.writerow([d['id'], d.get('title') or '', d.get('org') or '', st,
                        '; '.join(dict.fromkeys(raisons)), fmts, urls])
            n += 1
    print('unread rows', n, '->', out_path, flush=True)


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
    if has_flag('complete'):
        existing = arg_value('existing', '/tmp/dg/schemas2.jsonl')
        out = arg_value('out', '/tmp/dg/schemas3.jsonl')
        only = arg_value('only-ids')
        only_ids = json.load(open(only, encoding='utf-8')) if only else None
        limit = arg_value('limit')
        run_complete(cat, existing, out, int(limit) if limit else None,
                     int(arg_value('workers', 64)), only_ids)
        sys.exit(0)
    if has_flag('details'):
        out = arg_value('details-out', '/tmp/dg/details.jsonl')
        fetch_details(cat, sch, out, int(arg_value('workers', 48)))
        sys.exit(0)
    if has_flag('attach'):
        out = arg_value('out', '/tmp/dg/schemas4.jsonl')
        details = arg_value('details', '/tmp/dg/details.jsonl')
        run_attach(cat, sch, out, details, geo_dir)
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
        unread_out = arg_value('unread-out')
        if unread_out:
            export_unread(catalog, schemas, unread_out)
        print('report ->', out_path)
