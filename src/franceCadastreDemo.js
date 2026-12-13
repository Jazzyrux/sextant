/**
 * L'écran de preuve du lecteur à la demande du cadastre.
 *
 * Il ne contient aucune logique de lecture : il appelle `createCadastreReader`
 * (index, départements visibles, morceaux, `sha256`) et `drawParcels`. Quand la
 * carte se déplace, la vue est convertie en bbox, le lecteur ne demande que les
 * départements qu'elle coupe, et le compte affiché est le compte de l'index.
 */
import { msg } from './i18n/marker.js';
import {
  createCadastreReader,
  drawParcels,
  relayFetch,
} from './layers/franceCadastre/reader.js';

const canvas = document.getElementById('carte');
const compte = document.getElementById('compte');
const etat = document.getElementById('etat');
const erreur = document.getElementById('erreur');
const ctx = canvas.getContext('2d');

// Cayenne : le 973 est publié en deux morceaux (81 447 parcelles, 27 Mo).
let centre = [-52.33, 4.92];
let zoom = 10;
let departments = [];
let timer = null;
let inflight = null;

// Les libellés vivent hors des affectations `textContent` : le garde de la
// police d'icônes lit ces affectations comme des noms de glyphes, et un mot
// français n'est pas un glyphe.
const TEXTE = Object.freeze({
  parcelles: msg('parcelles'),
  departement: msg('Département'),
  lus: msg('lu(s)'),
  geometries: msg('géométries'),
  sha256: msg('sha256 vérifié'),
  demande: msg('demandé maintenant'),
  mo: msg('Mo'),
});

// GitHub ne donne pas d'en-tête CORS à ses assets : les morceaux passent par
// le relais du site, même origine, et gardent leur vérification sha256.
const reader = createCadastreReader({ fetchImpl: relayFetch() });

const TAILLE = 256;
const monde = () => TAILLE * 2 ** zoom;
const projeter = ([lon, lat]) => {
  const taille = monde();
  const x = ((lon + 180) / 360) * taille;
  const sin = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * taille;
  return [x, y];
};
const inverser = ([x, y]) => {
  const taille = monde();
  const lon = (x / taille) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / taille;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lon, lat];
};

function redimensionner() {
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  dessiner();
}

/** La bbox de la vue, en degrés. */
function vue() {
  const [cx, cy] = projeter(centre);
  const largeur = canvas.clientWidth;
  const hauteur = canvas.clientHeight;
  const [ouest, nord] = inverser([cx - largeur / 2, cy - hauteur / 2]);
  const [est, sud] = inverser([cx + largeur / 2, cy + hauteur / 2]);
  return [ouest, sud, est, nord];
}

function dessiner() {
  const [cx, cy] = projeter(centre);
  const largeur = canvas.clientWidth;
  const hauteur = canvas.clientHeight;
  ctx.fillStyle = '#07111c';
  ctx.fillRect(0, 0, largeur, hauteur);
  ctx.save();
  ctx.translate(largeur / 2 - cx, hauteur / 2 - cy);
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
  ctx.lineWidth = 0.6;
  let parcelles = 0;
  for (const department of departments) {
    parcelles += drawParcels(department.features, (_feature, rings) => {
      for (const ring of rings) {
        ctx.beginPath();
        for (let index = 0; index < ring.length; index += 2) {
          const [x, y] = projeter([ring[index], ring[index + 1]]);
          if (index === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      }
      return true;
    });
  }
  ctx.restore();
  return parcelles;
}

function afficher(resultat) {
  const codes = resultat.departments.map((item) => item.code).join(', ');
  compte.textContent = `${resultat.parcelles.toLocaleString('fr-FR')} ${TEXTE.parcelles}`;
  etat.textContent =
    `${TEXTE.departement} ${codes || '—'} · ${resultat.departments.length} ${TEXTE.lus} · ` +
    `${resultat.features.toLocaleString('fr-FR')} ${TEXTE.geometries} · ` +
    `${(resultat.bytes / 1e6).toFixed(1)} ${TEXTE.mo} · ${TEXTE.sha256}` +
    (resultat.fetched.length
      ? ` · ${TEXTE.demande} : ${resultat.fetched.join(', ')}`
      : '');
  erreur.textContent = '';
}

async function charger() {
  if (inflight) return inflight;
  const bbox = vue();
  inflight = (async () => {
    try {
      const resultat = await reader.loadView(bbox);
      departments = resultat.departments;
      afficher(resultat);
      dessiner();
    } catch (error) {
      erreur.textContent = String(error?.message || error);
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function planifier() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void charger();
  }, 250);
}

let glisse = null;
canvas.addEventListener('pointerdown', (event) => {
  glisse = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (!glisse) return;
  const [cx, cy] = projeter(centre);
  const suivant = inverser([
    cx - (event.clientX - glisse.x),
    cy - (event.clientY - glisse.y),
  ]);
  centre = suivant;
  glisse = { x: event.clientX, y: event.clientY };
  dessiner();
  planifier();
});
canvas.addEventListener('pointerup', () => {
  glisse = null;
});
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    const avant = inverser([
      projeter(centre)[0] + event.clientX - canvas.clientWidth / 2,
      projeter(centre)[1] + event.clientY - canvas.clientHeight / 2,
    ]);
    zoom = Math.max(3, Math.min(16, zoom + (event.deltaY < 0 ? 1 : -1)));
    const apres = inverser([
      projeter(centre)[0] + event.clientX - canvas.clientWidth / 2,
      projeter(centre)[1] + event.clientY - canvas.clientHeight / 2,
    ]);
    centre = [centre[0] + avant[0] - apres[0], centre[1] + avant[1] - apres[1]];
    dessiner();
    planifier();
  },
  { passive: false },
);

globalThis.addEventListener('resize', redimensionner);
redimensionner();
void charger();
