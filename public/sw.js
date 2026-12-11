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
//   4. Les assets (`/assets/*`) ne sont pas interceptés : ils passent par le
//      cache HTTP du navigateur. Une première version les mettait dans le
//      Cache API et le gros bundle d'entrée (plusieurs Mo) faisait échouer
//      l'écriture, donc la réponse entière : l'application ne démarrait plus.
//      Le worker ne touche plus qu'à la navigation.

const CACHE = 'sextant-shell-v3';
const SHELL = ['/', '/manifest.webmanifest', '/logo.svg', '/icons/icon-180.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE);
        // Un préchargement incomplet ne doit pas empêcher l'installation : la
        // navigation réseau reste la source de vérité.
        await cache.addAll(SHELL);
      } catch {
        // Le hors ligne est un secours, pas une condition d'installation.
      }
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
      try {
        const cache = await caches.open(CACHE);
        await cache.put('/', fresh.clone());
      } catch {
        // Une écriture de cache ratée ne doit pas perdre la réponse.
      }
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

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(navigation(request));
});
