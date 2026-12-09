#!/usr/bin/env python3
"""Contrôle les IDs, dépendances, liens, sources, index et Canvas de l'extension."""
from pathlib import Path
from collections import Counter
import argparse, json, re, sys
from urllib.parse import unquote
from indexer import metadata, expected

ROOT=Path(__file__).resolve().parents[1]
VAULT=ROOT.parent

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rapport',type=Path)
    args=parser.parse_args()
    errors=[]; ids={}; nodes={}; counts=Counter(); checked_links=0; actions=0
    for path in sorted(ROOT.rglob('*.md')):
        text=path.read_text(encoding='utf-8')
        try:meta=metadata(text)
        except ValueError as exc:errors.append(str(path)+': '+str(exc));continue
        if meta.get('id'):
            ident=meta['id']
            if ident in ids:errors.append('ID dupliqué : '+ident)
            ids[ident]=path; nodes[ident]=meta; counts[meta.get('type','inconnu')]+=1
            if any(not isinstance(n,int) or not 1<=n<=114 for n in meta.get('pages_pdf',[])):
                errors.append('Page PDF hors périmètre : '+ident)
        for aid in re.findall(r'^- \[[ x]\] \*\*([A-Z0-9-]+-A\d{2})\*\* — ',text,re.M):
            if aid in ids:errors.append('Action dupliquée : '+aid)
            ids[aid]=path;actions+=1
        # Le texte source et les exemples de code ne sont pas des liens à résoudre.
        clean=re.sub(r'^```.*?^```[^\n]*$','',text,flags=re.M|re.S)
        for target in re.findall(r'\]\(([^\s)]+)\)',clean):
            if re.match(r'^[a-zA-Z][\w+.-]*:',target) or target.startswith('#'):continue
            checked_links+=1
            target=unquote(target.split('#',1)[0])
            resolved=(path.parent/target).resolve()
            if not resolved.is_relative_to(VAULT):errors.append('Lien hors coffre : '+str(path)+' → '+target)
            elif not resolved.exists():errors.append('Lien absent : '+str(path)+' → '+target)
    graph={}
    for ident,meta in nodes.items():
        deps=meta.get('depends_on',[])
        graph[ident]=deps
        for dep in deps:
            if dep not in ids:errors.append('Dépendance inconnue : '+ident+' → '+dep)
        if meta.get('parent') and meta['parent'] not in ids:errors.append('Parent inconnu : '+ident+' → '+meta['parent'])
    seen=set(); active=set()
    def visit(n):
        if n in active:errors.append('Cycle de dépendances : '+n);return
        if n in seen:return
        active.add(n)
        for z in graph.get(n,[]):visit(z)
        active.remove(n);seen.add(n)
    for n in graph:visit(n)
    missing=[n for n in range(1,115) if 'PDF-'+str(n).zfill(3) not in ids]
    if missing:errors.append('Pages sources manquantes : '+str(missing))
    catalogue=sum(counts[k] for k in ['couche','vue','etude','croisement','frontiere'])
    if catalogue!=3620:errors.append('Le catalogue source doit garder 3 620 entrées ; trouvé '+str(catalogue))
    canvas=json.loads((ROOT/'PLAN.canvas').read_text(encoding='utf-8'))
    cids=[x['id'] for x in canvas.get('nodes',[])]
    if len(cids)!=len(set(cids)):errors.append('Nœuds Canvas dupliqués')
    for n in canvas.get('nodes',[]):
        if n.get('type')=='file' and not (VAULT/n['file']).is_file():errors.append('Fichier Canvas absent : '+n['file'])
    for e in canvas.get('edges',[]):
        if e['fromNode'] not in cids or e['toNode'] not in cids:errors.append('Arête Canvas invalide : '+e['id'])
    indexes=expected()
    actual={p.name:p.read_text(encoding='utf-8') for p in (ROOT/'index').glob('*.jsonl')}
    if indexes!=actual:errors.append('Index périmé ; lancer outils/indexer.py.')
    report={'ok':not errors,'notes_extension':sum(counts.values()),'ids':len(ids),'actions_elementaires':actions,'liens_locaux_verifies':checked_links,'catalogue':catalogue,'pages_source':114-len(missing),'types':dict(sorted(counts.items())),'erreurs':errors}
    if args.rapport:
        args.rapport.parent.mkdir(parents=True,exist_ok=True)
        args.rapport.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False,indent=2))
    return 0 if report['ok'] else 1

if __name__=='__main__':sys.exit(main())
