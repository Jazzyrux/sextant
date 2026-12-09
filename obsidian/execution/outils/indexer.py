#!/usr/bin/env python3
"""Reconstruit les index de l'extension depuis les Markdown, sans les modifier."""
from pathlib import Path
import argparse, json, re, sys

ROOT = Path(__file__).resolve().parents[1]
VAULT = ROOT.parent

def metadata(text):
    if not text.startswith('---\n'):
        return {}
    head = text.split('\n---\n', 1)[0][4:]
    result = {}
    for line in head.splitlines():
        if ':' not in line:
            continue
        key, value = line.split(':', 1)
        try:
            result[key] = json.loads(value.strip())
        except json.JSONDecodeError as exc:
            raise ValueError('Métadonnée JSON/YAML invalide : '+key) from exc
    return result

def records():
    output=[]
    for path in sorted(ROOT.rglob('*.md')):
        text=path.read_text(encoding='utf-8')
        meta=metadata(text)
        if not meta.get('id'):
            continue
        rec={k:meta[k] for k in ('id','title','type','statut','volume','parent','depends_on','pages_pdf','execution_status','vague','depends_on_enrichi','vagues_observation') if k in meta}
        rec['path']=path.relative_to(VAULT).as_posix()
        output.append(rec)
        for checked,aid,title in re.findall(r'^- \[([ x])\] \*\*([A-Z0-9-]+-A\d{2})\*\* — (.*)$',text,re.M):
            output.append({'id':aid,'title':title,'type':'action_elementaire','statut':'proposition','execution_status':'cochee_a_verifier' if checked=='x' else 'a_qualifier','volume':meta.get('volume'),'parent':meta['id'],'path':rec['path']+'#actions'})
    return output

def partition(item):
    path=item['path']
    if path.startswith('execution/catalogue/'):
        return 'catalogue-'+path.split('/')[2] if len(path.split('/'))>3 else 'navigation'
    if item.get('volume') and not path.startswith('execution/sources/'):
        return item['volume']
    if path.startswith('execution/sources/'):
        return 'sources'
    return 'transverse'

def expected():
    data={}
    for item in records():
        data.setdefault(partition(item),[]).append(item)
    return {key+'.jsonl':''.join(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n' for row in rows) for key,rows in data.items()}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check',action='store_true',help='vérifie sans écrire')
    args=parser.parse_args()
    data=expected(); directory=ROOT/'index'
    existing={p.name:p.read_text(encoding='utf-8') for p in directory.glob('*.jsonl')} if directory.exists() else {}
    if args.check:
        different=sorted(set(data)^set(existing) | {k for k in data.keys()&existing.keys() if data[k]!=existing[k]})
        print(json.dumps({'ok':not different,'index_differents':different,'fichiers_index':len(data)},ensure_ascii=False))
        return 1 if different else 0
    directory.mkdir(parents=True,exist_ok=True)
    for name,text in data.items():
        (directory/name).write_text(text,encoding='utf-8',newline='\n')
    for name in set(existing)-set(data):
        (directory/name).unlink()
    print(json.dumps({'ok':True,'fichiers_index':len(data),'objets':sum(x.count('\n') for x in data.values())},ensure_ascii=False))
    return 0

if __name__=='__main__':
    sys.exit(main())
