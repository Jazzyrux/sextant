// Cycle de la page : lecture, sondage du sha, mise à jour sans clic.
// Le rendu est dans vue.js. La page ne parle qu'à la petite fonction serveur.

const INTERVALLE = 30000;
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
    const data = await lire('./api/etat');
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

async function sonder() {
  if (!etat) { await charger(); return; }
  try {
    const t = await lire('./api/sha');
    if (!t || !t.sha) throw new Error('sha absent');
    if (t.sha !== shaAffiche) {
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
