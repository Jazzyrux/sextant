import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'

const env = {window:{}, TextDecoder, Float32Array, Uint32Array}
vm.runInNewContext(readFileSync(new URL('../public/atlas/reconstruction-glb.js', import.meta.url), 'utf8'), env)
const load = env.window.AtlasReconstructionGLB

function fixture(change = () => {}) {
  const doc = {
    asset:{version:'2.0'}, scene:1, scenes:[{nodes:[]},{nodes:[0]}],
    nodes:[{translation:[4,5,6],children:[1,2]},
      {mesh:0,scale:[2,1,1],rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2]},
      {mesh:0,matrix:[-1,0,0,0,0,1,0,0,0,0,1,0,4,5,6,1]}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[1,.5,0,1]}}],
    buffers:[{byteLength:54}],
    bufferViews:[{buffer:0,byteLength:48,byteStride:16},{buffer:0,byteOffset:48,byteLength:6}],
    accessors:[{bufferView:0,type:'VEC3',count:3,componentType:5126},
      {bufferView:1,type:'SCALAR',count:3,componentType:5123}]
  }
  const bin = Buffer.alloc(56)
  bin.writeFloatLE(1,16); bin.writeFloatLE(1,36)
  bin.writeUInt16LE(1,50); bin.writeUInt16LE(2,52)
  change(doc, bin)
  const json = JSON.stringify(doc)
  const size = Math.ceil(json.length/4)*4
  const out = Buffer.alloc(28+size+bin.length,32)
  out.write('glTF'); out.writeUInt32LE(2,4); out.writeUInt32LE(out.length,8)
  out.writeUInt32LE(size,12); out.write('JSON',16); out.write(json,20)
  out.writeUInt32LE(bin.length,20+size); out.write('BIN\0',24+size); bin.copy(out,28+size)
  return out.buffer
}

test('Scène active, placements emboîtés, rotation, réflexion, entrelacement et matériau', () => {
  const [a,b] = load(fixture())
  assert.ok(a.positions instanceof Float32Array && b.indices instanceof Uint32Array)
  assert.deepEqual([...a.positions],[4,5,6,4,7,6,3,5,6])
  assert.deepEqual([...b.positions],[8,10,12,7,10,12,8,11,12])
  assert.deepEqual([...b.indices],[0,2,1])
  assert.equal(a.color,'#ffbc00')
  assert.notEqual(a.id,b.id)
})
test('Triangles non indexés et couleur par défaut', () => {
  const [p] = load(fixture(d => d.meshes[0].primitives = [{attributes:{POSITION:0}}]))
  assert.deepEqual([...p.indices],[0,1,2])
  assert.equal(p.color,'#ffffff')
})
test('Refus des géométries incomplètes, externes, animées ou non prises en charge', () => {
  for (const [change, reason] of [
    [d => d.nodes[0].children.push(0), /Cycle/],
    [d => d.meshes[0].primitives[0].mode = 1, /triangles/],
    [d => d.buffers[0].uri = 'remote.bin', /externe/],
    [d => d.extensionsRequired = ['KHR_draco_mesh_compression'], /Extension/],
    [d => d.accessors[0].count = 9999999, /hors du tampon/],
    [d => d.accessors[0].sparse = {}, /sparse/],
    [d => d.animations = [{}], /statique/],
    [(_,b) => b.writeFloatLE(NaN), /non finie/],
    [(_,b) => b.writeUInt16LE(3,48), /Indice/],
    [d => d.nodes = Array.from({length:130},(_,i)=>({children:[i+1]})), /profonde/]
  ]) assert.throws(() => load(fixture(change)),reason)
  assert.throws(() => load(fixture().slice(0,-1)),/Longueur/)
})

test('CLI Python avec maillage IFC simulé → GLB → ATLAS, deux objets dans le même repère', t => {
  const folder = mkdtempSync(join(tmpdir(),'atlas-ifc-'))
  t.after(() => rmSync(folder,{recursive:true,force:true}))
  const cli = fileURLToPath(new URL('../tools/revit-to-atlas.py',import.meta.url))
  const target = join(folder,'test.glb')
  const mock = `
import sys, runpy
from types import SimpleNamespace as N
settings = {}
def create_shape(s, product):
    assert settings == {"use-world-coords":True,"convert-back-units":False}
    x = 1000000 + product.dx
    geo = N(verts=(x,9,3,x+1,9,3,x,8,4,x,10,3),faces=(0,1,2,0,1,3),material_ids=(0,1),
            materials=[N(has_diffuse=True,diffuse=N(r=lambda:1,g=lambda:0,b=lambda:0)),
                       N(has_diffuse=True,diffuse=(0,1,0))])
    return N(geometry=geo)
geom = N(settings=lambda:N(set=settings.__setitem__),create_shape=create_shape)
products = [N(GlobalId=str(i)+'A'*21,dx=i,Representation=True,is_a=lambda _:False) for i in range(2)]
sys.modules['ifcopenshell']=N(open=lambda path:N(by_type=lambda t:products),geom=geom)
sys.modules['ifcopenshell.geom']=geom
sys.argv=sys.argv[1:]
runpy.run_path(sys.argv[0],run_name='__main__')
`
  const run = () => spawnSync('python3',['-c',mock,cli,'test.ifc',target,'--origin','1000000','9','3'],{encoding:'utf8'})
  const r=run()
  assert.equal(r.status,0,r.stderr)
  const bytes=readFileSync(target)
  const parts=load(Uint8Array.from(bytes).buffer)
  assert.equal(parts.length,4)
  assert.equal(parts[0].id,'0'+'A'.repeat(21))
  assert.equal(parts[1].id,parts[0].id+'#2')
  assert.deepEqual([...parts[0].positions],[0,0,0,1,0,0,0,1,1])
  assert.equal(parts[2].positions[0],1)
  assert.equal(parts[0].color,'#ff0000')
  assert.equal(parts[1].color,'#00ff00')
  assert.match(run().stderr,/existe déjà/)
})
