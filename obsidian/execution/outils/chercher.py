#!/usr/bin/env python3
"""Cherche un travail ou une source dans l'extension ATLAS sans charger tout le coffre."""
from pathlib import Path
import argparse, json, unicodedata

ROOT=Path(__file__).resolve().parents[1]
VAULT=ROOT.parent

def normalise(value):
    return ''.join(c for c in unicodedata.normalize('NFKD',str(value).casefold()) if not unicodedata.combining(c))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('requete')
    parser.add_argument('--volume',choices=['V01','V02','V03','V04','V05','V06'])
    parser.add_argument('--type',dest='kind')
    parser.add_argument('--limite',type=int,default=20)
    parser.add_argument('--texte',action='store_true',help='inclut le corps complet des notes')
    parser.add_argument('--json',action='store_true')
    args=parser.parse_args()
    tokens=normalise(args.requete).split()
    if not tokens or not 1<=args.limite<=200:
        parser.error('Requête non vide et limite de 1 à 200 requises.')
    files=sorted((ROOT/'index').glob('*.jsonl'))
    if not files:
        parser.error('Index absent ; lancer outils/indexer.py.')
    rows=[]; cache={}
    for path in files:
        for line in path.read_text(encoding='utf-8').splitlines():
            row=json.loads(line)
            if args.volume and row.get('volume')!=args.volume:continue
            if args.kind and row.get('type')!=args.kind:continue
            value=row['id']+' '+row.get('title','')
            if args.texte:
                filename=row['path'].split('#',1)[0]
                if filename not in cache:cache[filename]=(VAULT/filename).read_text(encoding='utf-8')
                value+=' '+cache[filename]
            if all(t in normalise(value) for t in tokens):rows.append(row)
    rows.sort(key=lambda r:(0 if normalise(r['id'])==normalise(args.requete) else 1,r['id']))
    if args.json:
        print(json.dumps({'total':len(rows),'resultats':rows[:args.limite]},ensure_ascii=False,indent=2))
    else:
        print(str(len(rows))+' résultat(s), '+str(min(len(rows),args.limite))+' affiché(s).')
        for row in rows[:args.limite]:
            print(row['id']+' | '+row.get('type','')+' | '+row.get('title','')+'\n  '+str(VAULT/row['path']))

if __name__=='__main__':main()
