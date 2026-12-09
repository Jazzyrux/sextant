// Sextant — état réel. Ce Worker sert la page et deux routes JSON.
// Le jeton GitHub vit dans un secret du Worker (env.GITHUB_TOKEN).
// Il ne part jamais vers le navigateur: la page n'appelle que /api/*.

const REPO = 'Jazzyrux/sextant';
const API = 'https://api.github.com';
const MEMO_MS = 20000;
const memo = new Map();

const TITRES = {
  '01': 'ATLAS, infrastructure de coordination du monde réel',
  '02': 'Conception équipes permanentes et déploiement mondial',
  '03': 'Laboratoire, études, recherches et simulations',
  '04': 'Intelligence du monde et apprentissage continu',
  '05': 'Starnet et commercialisation',
  '06': 'Réseau indépendant d’exploitation autonome',
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/api/sha') return await routeSha(env);
      if (url.pathname === '/api/etat') return await routeEtat(env);
      if (url.pathname === '/api/sante') return json({ jeton: Boolean(env.GITHUB_TOKEN), depot: REPO });
    } catch (e) {
      return json({ erreur: String(e && e.message || e) }, e && e.message === 'JETON_ABSENT' ? 503 : 502);
    }
    return env.ASSETS.fetch(req);
  },
};

function json(o, statut = 200) {
  return new Response(JSON.stringify(o), {
    status: statut,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

async function gh(env, chemin, brut = false) {
  if (!env.GITHUB_TOKEN) throw new Error('JETON_ABSENT');
  const r = await fetch(API + chemin, {
    headers: {
      authorization: 'Bearer ' + env.GITHUB_TOKEN,
      accept: brut ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'sextant-etat',
    },
  });
  if (!r.ok) throw new Error('GITHUB_' + r.status);
  return brut ? r.text() : r.json();
}

function lireJson(txt, defaut) {
  try { return JSON.parse(txt); } catch { return defaut; }
}

function commitResume(c) {
  return {
    sha: c.sha,
    court: String(c.sha || '').slice(0, 7),
    message: (c.commit && c.commit.message || '').split('\n')[0],
    date: c.commit && c.commit.author && c.commit.author.date || null,
    auteur: c.commit && c.commit.author && c.commit.author.name || null,
  };
}

async function routeSha(env) {
  const c = await gh(env, `/repos/${REPO}/commits/main`);
  return json(commitResume(c));
}

async function routeEtat(env) {
  const c = await gh(env, `/repos/${REPO}/commits/main`);
  const commit = commitResume(c);
  const connu = memo.get(commit.sha);
  if (connu && Date.now() - connu.at < MEMO_MS) return json(connu.data);

  const arbre = await gh(env, `/repos/${REPO}/git/trees/main?recursive=1`);
  const fichiers = (arbre.tree || []).filter((e) => e.type === 'blob');

  const txt = async (chemin) => {
    try { return await gh(env, `/repos/${REPO}/contents/${chemin}?ref=main`, true); }
    catch { return null; }
  };
  const [openapiTxt, layersTxt, tachesTxt] = await Promise.all([
    txt('services/registers/openapi.json'),
    txt('data/sources/layers.json'),
    txt('obsidian/TACHES-GLOBALES.md'),
  ]);

  const chaines = await Promise.all([
    lireChaineComplete(env, fichiers, 'AO', 'Angola'),
    lireChaineComplete(env, fichiers, 'AU', 'Australie'),
  ]);

  const data = {
    genere_le: new Date().toISOString(),
    depot: REPO,
    commit,
    api: lireApi(lireJson(openapiTxt, null)),
    coffre: lireCoffre(fichiers, tachesTxt),
    chaines,
    sources: lireSources(lireJson(layersTxt, null)),
    workflows: await lireWorkflows(env),
  };
  memo.set(commit.sha, { at: Date.now(), data });
  return json(data);
}

function lireApi(oa) {
  const endpoints = [];
  if (oa && oa.paths) {
    for (const [chemin, ops] of Object.entries(oa.paths)) {
      for (const [m, op] of Object.entries(ops || {})) {
        if (!['get', 'post', 'put', 'patch', 'delete'].includes(m)) continue;
        endpoints.push({
          methode: m.toUpperCase(),
          chemin,
          resume: (op && (op.summary || op.operationId)) || '',
        });
      }
    }
  }
  endpoints.sort((a, b) => a.chemin.localeCompare(b.chemin) || a.methode.localeCompare(b.methode));
  return {
    titre: oa && oa.info && oa.info.title || 'API de registres',
    version: oa && oa.info && oa.info.version || null,
    openapi: oa && oa.openapi || null,
    lecture: oa ? 'services/registers/openapi.json' : 'fichier absent',
    endpoints,
    nombre: endpoints.length,
  };
}

function lireCoffre(fichiers, tachesTxt) {
  const volumes = {};
  let notesVault = 0;
  for (const f of fichiers) {
    const m = /^obsidian\/volumes\/vol-(\d+)\/.+\.md$/.exec(f.path);
    if (m) { volumes[m[1]] = (volumes[m[1]] || 0) + 1; continue; }
    if (/^obsidian\/[^/]+\.md$/.test(f.path)) notesVault++;
  }
  const liste = Object.keys(volumes).sort().map((id) => ({
    id,
    titre: TITRES[id] || '',
    notes: volumes[id],
  }));
  const total = liste.reduce((s, v) => s + v.notes, 0);

  const t = tachesTxt || '';
  const cases = (t.match(/^\s*[-*]\s*\[[ xX]\]/gm) || []).length;
  const faites = (t.match(/^\s*[-*]\s*\[xX]\]/gm) || []).length;
  const lignes = (t.match(/^\|\s*T-?\d+/gm) || []).length;

  const appr = fichiers.filter((f) => /^obsidian\/apprentissages\/.+\.md$/.test(f.path)).length;

  return {
    volumes: liste,
    notes_total: total,
    notes_racine: notesVault,
    taches: { total: cases || lignes, faites: cases ? faites : null, lecture: 'obsidian/TACHES-GLOBALES.md' },
    apprentissages: appr,
  };
}

function lireChaine(fichiers, iso, nom) {
  const prefixe = 'chain/' + iso + '/';
  const dedans = fichiers.filter((f) => f.path.startsWith(prefixe));
  const locaux = dedans.map((f) => ({ nom: f.path.slice(prefixe.length), taille: f.size || 0 }));
  const sortie = { 1: 'step1-sources.json', 2: 'step2-sources-validees.json', 3: 'step3-dossier.json' };
  const nums = new Set([1, 2, 3]);
  for (const f of locaux) {
    const m = /^step(\d)[-.]/.exec(f.nom);
    if (m) nums.add(Number(m[1]));
  }
  const maillons = [...nums].sort((a, b) => a - b).map((n) => {
    const fs = locaux.filter((f) => new RegExp('^step' + n + '[-.]').test(f.nom));
    return {
      n,
      fait: sortie[n] ? locaux.some((f) => f.nom === sortie[n]) : fs.length > 0,
      attendu: sortie[n] || null,
      fichiers: fs,
    };
  });
  return {
    iso,
    nom,
    present: dedans.length > 0,
    fichiers: locaux.sort((a, b) => a.nom.localeCompare(b.nom)),
    maillons,
    atteint: null,
    plafond_atteint: null,
    affirmations: null,
    dossier: null,
  };
}

async function lireChaineComplete(env, fichiers, iso, nom) {
  const c = lireChaine(fichiers, iso, nom);
  const d = await lireDossier(env, iso);
  const e = etatDuDossier(d);
  c.dossier = d ? 'chain/' + iso + '/step3-dossier.json' : null;
  c.atteint = e.atteint;
  c.plafond_atteint = e.plafond_atteint;
  c.affirmations = e.affirmations;
  return c;
}

async function lireDossier(env, iso) {
  try {
    const t = await gh(env, `/repos/${REPO}/contents/chain/${iso}/step3-dossier.json?ref=main`, true);
    return lireJson(t, null);
  } catch { return null; }
}

function etatDuDossier(d) {
  if (!d) return { atteint: null, plafond_atteint: null, affirmations: null };
  let atteint = null;
  let plafond = null;
  if (typeof d.state === 'string') atteint = d.state;
  if (d.state && typeof d.state === 'object') {
    if (typeof d.state.reached === 'string') atteint = d.state.reached;
    if (typeof d.state.ceiling === 'string') plafond = d.state.ceiling;
  }
  if (typeof d.state_ceiling_reached === 'string') plafond = d.state_ceiling_reached;
  if (d.state_ceiling_reached === true) plafond = plafond || 'oui';
  const n = Array.isArray(d.claims) ? d.claims.length : null;
  return { atteint, plafond_atteint: plafond, affirmations: n };
}

function lireSources(L) {
  const couches = (L && L.layers) || [];
  const garde = (l) => ({
    id: l.id,
    nom: l.nom,
    type: l.type,
    http: l.http,
    licence: l.licence && l.licence.nom || 'non lue',
    couverture: l.couverture == null ? 'non vérifiée' : (typeof l.couverture === 'string' ? l.couverture : JSON.stringify(l.couverture)),
    verifie: l.verifie === true,
  });
  return {
    verifie_le: L && L.verifie_le || null,
    regle: L && L.regle || null,
    retenues: couches.filter((l) => l.retenue === true).map(garde),
    ecartees: couches.filter((l) => l.retenue !== true).map(garde),
    pays: ((L && L.countries) || []).map((p) => ({
      iso2: p.iso2,
      nom: p.name,
      autorite: p.autorite_locale && p.autorite_locale.nom || null,
      plafond: p.plafond || 'non tranché',
      replis: (p.replis || []).length,
      non_prouve: (p.ce_que_le_monde_ne_prouve_pas || []).length,
    })),
  };
}

async function lireWorkflows(env) {
  try {
    const j = await gh(env, `/repos/${REPO}/actions/runs?branch=main&per_page=40`);
    const vus = new Map();
    for (const r of j.workflow_runs || []) {
      if (vus.has(r.workflow_id)) continue;
      vus.set(r.workflow_id, {
        nom: r.name,
        conclusion: r.conclusion || r.status,
        statut: r.status,
        lien: r.html_url,
        date: r.created_at,
        evenement: r.event,
      });
    }
    return [...vus.values()];
  } catch (e) {
    return [];
  }
}

export { etatDuDossier, lireDossier, lireApi, lireCoffre, lireChaine, lireSources, commitResume, lireJson };
