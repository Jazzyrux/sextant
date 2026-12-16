// Read the already configured local bridge. Export only the geometry envelopes.
import { writeFile } from 'node:fs/promises';
import { lireGeometrie } from '../mcp/sextant-3d/revit.mjs';
const file=process.argv[2];
if(!file?.endsWith('.json'))throw Error('Usage : node tools/revit-snapshot.mjs phase.json');
const result=await lireGeometrie();
if(result.etat!=='ok')throw Error('Lecture du pont local impossible · '+result.etat);
const {primitives,lignes,sansPosition}=result;
await writeFile(file, JSON.stringify({etat:'ok',primitives,lignes,sansPosition}),{flag:'wx',mode:0o600});
console.log(primitives.length+' enveloppes exportées, '+sansPosition+' lignes sans position.');
