// Service worker : la coquille HTML vient toujours du réseau.
//
// Le piège corrigé ici : un service worker qui sert la navigation depuis son
// cache garde une coquille HTML qui pointe vers un ancien bundle. Tant que
// l'onglet reste ouvert, l'ancien worker n'est pas remplacé et le téléphone
// montre l'ancien front pendant des semaines.
//
// Règles :
//   1. Navigation (mode `navigate`) : réseau d'abord, cache seulement si le
//      réseau échoue. Aucune coquille HTML servie depuis le cache en ligne.
//   2. `skipWaiting` à l'installation et `clients.claim` à l'activation : le
//      nouveau worker prend la main sans attendre la fermeture des onglets.
//   3. À l'activation, tout cache qui n'est pas `CACHE` est supprimé. Le nom
//      porte la version : le changer vide les anciens caches.
//   4. Les assets hachés (`/assets/*`) sont immuables : leur nom change avec
//      leur contenu, donc cache d'abord pour eux est sûr.

const CACHE = 'sextant-shell-v2';
const SHELL = ['/', '/manifest.webmanifest', '/logo.svg', '/icons/icon-180.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // Un préchargement incomplet ne doit pas empêcher l'installation : la
      // navigation réseau reste la source de vérité.
      await cache.addAll(SHELL).catch(() => {});
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([CACHE]);
      const names = await caches.keys();
      await Promise.all(names.filter((name) => !keep.has(name)).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

/** Navigation : le réseau répond, le cache ne sert qu'hors ligne. */
async function navigation(request) {
  try {
    // `no-store` : ni le cache HTTP ni celui du worker ne peuvent rendre une
    // coquille périmée quand le réseau répond.
    const fresh = await fetch(request, { cache: 'no-store' });
    if (fresh.ok) {
      const cache = await caches.open(CACHE);
      await cache.put('/', fresh.clone());
    }
    return fresh;
  } catch (error) {
    const cache = await caches.open(CACHE);
    const offline =
      (await cache.match(request)) || (await cache.match('/')) || (await cache.match('/index.html'));
    if (offline) return offline;
    throw error;
  }
}

/** Asset haché : son nom change avec son contenu, le cache est sûr. */
async function hashedAsset(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const fresh = await fetch(request);
  if (fresh.ok) await cache.put(request, fresh.clone());
  return fresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(navigation(request));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(hashedAsset(request));
  }
});
