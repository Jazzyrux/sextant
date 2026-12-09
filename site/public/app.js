// Cycle de la page : lecture des fichiers publiés, sondage du sha, mise à jour sans clic.
// Le rendu est dans vue.js. Aucun jeton ici : tout est public.

const INTERVALLE = 30000;
const DEPOT = 'Jazzyrux/sextant';
const $ = (id) => document.getElementById(id);

let etat = null;
let shaAffiche = null;
let dernierSucces = null;

const heure = (d) => new Date(d || Date.now()).toLocaleTimeString('fr-FR', { hour12: false });

async function lire(chemin) {
  const r = await fetch(chemin + (chemin.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

function indicateur(mode, texte) {
  const el = $('ind');
  el.className = 'ind';
  if (mode === 'ok') { el.classList.add('ok'); el.textContent = 'à jour · ' + heure(); }
  else if (mode === 'neuf') { el.classList.add('neuf'); el.textContent = 'nouvelle version · ' + heure(); }
  else if (mode === 'alerte') { el.classList.add('alerte'); el.textContent = texte || 'données indisponibles'; }
  else { el.textContent = texte || 'vérification…'; }
  if (dernierSucces) $('succes').textContent = 'Dernier succès : ' + heure(dernierSucces);
}

function message(texte, visible) {
  const el = $('erreur');
  el.hidden = !visible;
  if (visible) el.textContent = texte;
}

async function charger() {
  try {
    const data = await lire('./data/etat.json');
    if (!data || !data.commit) throw new Error('données incomplètes');
    etat = data;
    shaAffiche = data.commit.sha;
    dernierSucces = new Date();
    rendre(data);
    message('', false);
    indicateur('ok');
  } catch (e) {
    // on garde les dernières données affichées, jamais de page blanche
    if (!etat) {
      message('Les données ne sont pas joignables (' + e.message + '). La page réessaie seule toutes les 30 s.', true);
      indicateur('alerte', 'connexion impossible');
    } else {
      indicateur('alerte', 'hors ligne · dernier succès ' + heure(dernierSucces));
    }
  }
}

// 1) le sha de tête par l'API GitHub publique ; 2) à défaut, le sha publié avec le site.
async function shaDeTete() {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch('https://api.github.com/repos/' + DEPOT + '/commits/main', {
      headers: { accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: ctl.signal,
    });
    clearTimeout(t);
    if (r.ok) {
      const j = await r.json();
      if (j && j.sha) return j.sha;
    }
  } catch (e) { /* on passe au fichier publié */ }
  const v = await lire('./data/version.json');
  return v && v.sha ? v.sha : null;
}

async function sonder() {
  if (!etat) { await charger(); return; }
  try {
    const sha = await shaDeTete();
    if (!sha) throw new Error('sha absent');
    if (sha !== shaAffiche) {
      indicateur('neuf');
      await charger();
    } else {
      dernierSucces = new Date();
      indicateur('ok');
    }
  } catch (e) {
    indicateur('alerte', 'hors ligne · dernier succès ' + heure(dernierSucces));
  }
}

indicateur('attente', 'connexion…');
charger();
setInterval(() => { if (!document.hidden) sonder(); }, INTERVALLE);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sonder(); });
window.addEventListener('online', () => sonder());
