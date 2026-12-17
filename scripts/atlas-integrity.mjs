// Build receipt for the actual public data files. It does not certify live upstreams.
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function inventoryReceipt(root){
  const read=async path=>JSON.parse(await readFile(resolve(root,path),'utf8'));
  const {layers}=await read('data/layers/index.json');
  const sources=await read('data/live-sources/index.json');
  const files=Object.create(null);
  async function add(path){
    if(Object.hasOwn(files,path))throw Error('Duplicate asset '+path);
    let size=0;
    const h=createHash('sha256');
    for await(const bytes of createReadStream(resolve(root,path))){size+=bytes.length;h.update(bytes)}
    if(!size)throw Error('Empty asset '+path);
    files[path]={size,sha256:h.digest('hex')};
  }
  await add('data/layers/index.json');
  await add('data/live-sources/index.json');
  const series=Object.create(null);
  for(const layer of layers){
    if(!/^[a-zA-Z0-9_.-]+$/.test(layer.id)||series[layer.id])throw Error('Invalid layer id');
    const count=layer.parts===0?1:(layer.parts??1);
    if(!Number.isSafeInteger(count)||count<1||count>10000)throw Error('Invalid part count '+layer.id);
    const paths=[];
    for(let i=1;i<=count;i++){
      const path='data/layers/'+layer.id+(count>1?'.part-'+String(i).padStart(2,'0'):'')+'.json';
      await add(path);paths.push(path);
    }
    const size=paths.reduce((s,path)=>s+files[path].size,0);
    series[layer.id]={readAt:layer.readAt??null,paths,size,bytesDiffer:layer.bytes!=null && size!==layer.bytes,
      fingerprint:createHash('sha256').update(JSON.stringify(paths.map(p=>files[p].sha256))).digest('hex')};
  }
  let total=0;
  for(const shard of sources.shards){
    if(!/^live-sources\/[\w-]+$/.test(shard.nom))throw Error('Invalid shard');
    const path='data/'+shard.nom+'.json';
    await add(path);
    const part=await read(path);
    if(!Array.isArray(part.sources)||part.sources.length!==shard.entrees)throw Error('Invalid shard '+path);
    total+=part.sources.length;
  }
  if(total!==sources.count)throw Error('Source count mismatch');
  return {version:1,series,files,total};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  await import('./shard-large-layers.mjs');
  const result=await inventoryReceipt('dist');
  await writeFile('dist/data/atlas-integrity.json',JSON.stringify(result));
  console.log('ATLAS assets checked:',Object.keys(result.files).length,'sources:',result.total);
}
