import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../public/atlas/tile-globe.js', import.meta.url), 'utf8')
const cam = { lat: -37.81, lon: 144.96, zoom: 100, lens: 'Globe', R: 21000, W: 680, H: 480, dpr: 1 }

function setup() {
  let now = 0, id = 0, redraws = 0
  const timers = new Map(), requests = [], draws = []
  async function advance(ms) {
    const stop = now + ms
    await Promise.resolve()
    for (;;) {
      const next = [...timers.values()].filter(t => t.at <= stop).sort((a,b) => a.at - b.at)[0]
      if (!next) break
      now = next.at
      timers.delete(next.id)
      next.fn()
      await Promise.resolve()
    }
    now = stop
  }
  class Image {
    addEventListener(event, callback) { this[event] = callback }
    set src(url) { this.url = url; requests.push(this) }
    removeAttribute() { this.aborted = true }
    succeed() { this.complete = true; this.naturalWidth = 256; this.load() }
  }
  const ctx = {
    clearRect() { draws.length = 0 },
    drawImage(img, ...coords) { draws.push({img, coords}) }
  }
  const env = {
    Image, innerWidth: cam.W, innerHeight: cam.H,
    document: { createElement: () => ({dataset: {}, getContext: () => ctx}) },
    ATLAS_REDRAW: () => { redraws++ },
    setTimeout(fn, delay) {
      timers.set(++id, {id, fn, at: now + delay})
      return id
    },
    clearTimeout: key => timers.delete(key)
  }
  vm.runInNewContext(source, env)
  return {T: env.ATLAS_TILES, advance, requests, draws, redraws: () => redraws}
}

test('Une tuile lente ne bloque pas le premier affichage, les arrivées sont regroupées', async () => {
  const {T, requests, advance, draws, redraws} = setup()
  T.update(cam)
  await advance(30)
  const version = T.version
  assert.ok(requests.length > 2 && requests.length <= 10)
  requests[1].succeed()
  requests[2].succeed()
  await advance(55)
  assert.equal(T.version, version + 1)
  assert.equal(redraws(), T.version)
  assert.equal(T.metrics().loaded, 2)
  assert.equal(draws.length, 2)
  assert.ok(T.metrics().pending > 0)
  assert.deepEqual(T.canvas.dataset.view.split(',').map(Number),
    [cam.lon,T.view.mercMin,T.view.lonSpan,T.view.mercSpan])
})

test('Le zoom et le déplacement continus actualisent la fenêtre, puis le dernier cadre est affiné', async () => {
  const {T, advance, requests, draws} = setup()
  const frame = {...cam, moving: true}
  for (let i = 0; i < 24; i++) {
    frame.lon += 1
    T.update(frame)
    await advance(16)
  }
  assert.ok(T.version >= 2)
  const old = requests[0], z = T.metrics().zoomTile
  T.update({...frame, moving: false, zoom: 800, R: cam.R * 8, dpr: 2})
  const center = frame.lon
  frame.lon = 0
  await advance(30)
  assert.equal(T.view.centerLon, center)
  assert.ok(T.metrics().zoomTile > z)
  assert.equal(T.metrics().dpr, 2)
  old.succeed()
  await advance(60)
  assert.equal(draws.length, 0)
  assert.equal(T.metrics().loaded, 0)
})

test('Un changement de fournisseur écarte les arrivées tardives et conserve le dernier cadrage', async () => {
  const {T, advance, requests, draws} = setup()
  T.update(cam)
  await advance(30)
  const old = requests[0]
  T.update({...cam, lens:'Carte', lon:179.99})
  T.setMode('plan')
  assert.ok(old.aborted)
  assert.equal(T.view.centerLon, 179.99)
  old.succeed()
  await advance(150)
  assert.equal(draws.length, 0)
  assert.equal(T.version, 2)
  const plan = requests.filter(r => r.url.includes('openstreetmap'))
  assert.ok(plan.length)
  for (const r of plan) {
    const [,z,x,y] = r.url.match(/(\d+)\/(\d+)\/(\d+)\.png$/).map(Number)
    assert.ok(x < 2 ** z && y < 2 ** z)
  }
})

test('Une erreur est retentée une seule fois, les succès restent en cache', async () => {
  const {T, advance, requests} = setup()
  T.update(cam)
  await advance(30)
  requests[0].error()
  for (let i = 1; i < requests.length; i++) {
    requests[i].succeed()
    await advance(0)
  }
  const firstCount = requests.length
  assert.equal(T.metrics().failed, 1)
  assert.equal(T.metrics().pending, 0)
  await advance(1600)
  assert.equal(requests.length, firstCount + 1)
  assert.equal(requests.at(-1).url, requests[0].url)
  requests.at(-1).error()
  await advance(3000)
  assert.equal(requests.length, firstCount + 1)
  T.setMode('satellite')
  requests.at(-1).succeed()
  await advance(50)
  assert.equal(T.metrics().loaded,T.metrics().tiles)
  assert.equal(T.metrics().failed, 0)
  T.update({...cam, lon: cam.lon + 0.000001})
  await advance(30)
  assert.equal(T.metrics().pending,0)
  assert.equal(T.view.centerLon,cam.lon + 0.000001)
})

test('Une requête muette expire et libère sa place', async () => {
  const {T, advance, requests} = setup()
  T.update(cam)
  await advance(30)
  await advance(10000)
  assert.ok(requests[0].aborted)
  assert.ok(T.metrics().failed > 0)
  assert.ok(!T.metrics().pending || requests.length > 10)
})

test('Les fenêtres voisines partagent les requêtes dans la limite de dix téléchargements', async () => {
  const {T, advance, requests} = setup()
  for (let i = 0; i < 8; i++) {
    T.update({...cam, W: 1600, H: 1000, lon: cam.lon + i * 0.2})
    await advance(30)
    const active = requests.filter(r => !r.aborted)
    assert.equal(active.length, 10)
    assert.equal(new Set(active.map(r => r.url)).size, 10)
  }
  const current = requests.find(r => !r.aborted)
  current.succeed()
  await advance(60)
  assert.equal(T.metrics().loaded, 1)
})
