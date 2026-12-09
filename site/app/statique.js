(function () {
  var script = document.currentScript;
  var base = script ? new URL('.', script.src).pathname : '/sextant/';

  var SANS_SERVEUR = /^\/(?:sextant\/)?(?:api(?:\/|$)|health$)/;
  var reponse = function () {
    return new Response(
      JSON.stringify({ statique: true, erreur: 'SERVICE_ABSENT' }),
      { status: 503, statusText: 'Version statique', headers: { 'content-type': 'application/json' } },
    );
  };

  var vraiFetch = window.fetch ? window.fetch.bind(window) : null;
  if (vraiFetch && !window.__sextantStatique) {
    window.__sextantStatique = true;
    window.fetch = function (entree, options) {
      var url = typeof entree === 'string' ? entree : entree && entree.url;
      if (url) {
        var cible;
        try {
          cible = new URL(url, location.href);
        } catch (e) {
          cible = null;
        }
        if (cible && cible.origin === location.origin && SANS_SERVEUR.test(cible.pathname)) {
          return Promise.resolve(reponse());
        }
        if (/^wss?:/.test(url) && /\/api\//.test(url)) {
          return Promise.reject(new Error('service absent en version statique'));
        }
      }
      return vraiFetch(entree, options);
    };
  }

  if (navigator.sendBeacon) {
    var beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url) {
      var cible;
      try {
        cible = new URL(String(url), location.href);
      } catch (e) {
        cible = null;
      }
      if (cible && cible.origin === location.origin && SANS_SERVEUR.test(cible.pathname)) return true;
      return beacon.apply(null, arguments);
    };
  }

  function bande() {
    if (document.getElementById('statique-bande')) return;
    var d = document.createElement('div');
    d.id = 'statique-bande';
    d.setAttribute('role', 'status');
    d.style.cssText =
      'position:fixed;left:0;right:0;bottom:0;z-index:2147483000;' +
      'font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;' +
      'background:#10242e;color:#e9f3f7;padding:10px 44px 10px 14px;' +
      'box-shadow:0 -1px 0 rgba(255,255,255,.15);';
    d.innerHTML =
      '<b>Version statique.</b> Cette page est publiée par GitHub Pages : ' +
      'l’API des registres, la parole et les flux temps réel du serveur ne tournent pas ici. ' +
      'La carte et l’interface fonctionnent avec les fichiers publiés. ' +
      '<a href="' + base + 'statut/" style="color:#7fd8f7">État du projet</a> ' +
      '<span id="statique-version" style="white-space:nowrap"></span>';
    var x = document.createElement('button');
    x.type = 'button';
    x.textContent = '✕';
    x.setAttribute('aria-label', 'Fermer');
    x.style.cssText =
      'position:absolute;top:6px;right:8px;background:none;border:0;color:#e9f3f7;' +
      'font-size:15px;cursor:pointer;padding:4px 6px;';
    x.onclick = function () {
      d.remove();
    };
    d.appendChild(x);
    document.body.appendChild(d);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bande);
  } else {
    bande();
  }

  var DEPOT = 'Jazzyrux/sextant';
  var INTERVALLE = 30000;
  var shaVu = null;

  function version() {
    return document.getElementById('statique-version');
  }

  function direNouvelle(sha) {
    var v = version();
    if (!v) return;
    v.textContent = 'Nouvelle version publiée (' + String(sha).slice(0, 7) + '). ';
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Recharger';
    b.style.cssText =
      'margin-left:6px;background:#7fd8f7;color:#08202b;border:0;border-radius:6px;' +
      'padding:3px 9px;font:inherit;font-weight:600;cursor:pointer;';
    b.onclick = function () {
      location.reload();
    };
    v.appendChild(b);
  }

  async function sonder() {
    try {
      var r = await vraiFetch('https://api.github.com/repos/' + DEPOT + '/commits/main', {
        headers: { accept: 'application/vnd.github+json' },
        cache: 'no-store',
      });
      if (!r.ok) return;
      var j = await r.json();
      if (!j || !j.sha) return;
      if (!shaVu) {
        shaVu = j.sha;
        var v = version();
        if (v) v.textContent = 'Version publiée : ' + j.sha.slice(0, 7) + '. ';
        return;
      }
      if (j.sha !== shaVu) direNouvelle(j.sha);
    } catch (e) {
      /* réseau absent : la page garde ce qu'elle affiche */
    }
  }

  function suivreTete() {
    sonder();
    setInterval(function () {
      if (!document.hidden) sonder();
    }, INTERVALLE);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) sonder();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', suivreTete);
  } else {
    suivreTete();
  }
})();
