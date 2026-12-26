/**
 * Layer 3 — the extraction use case.
 *
 * Composes layer 1 (the working tree) and layer 2 (the scanners) into the two
 * questions the check asks: which messages exist, and which UI text is not
 * marked.
 */
import {
  markupFiles,
  readMarkup,
  readSource,
  sourceFiles,
  trackedFiles,
} from './io.mjs';
import { markupMessages, unmarkedMarkup } from './scan-markup.mjs';
import { scriptMessages, unmarkedScript } from './scan-script.mjs';
import { lineAt } from './text.mjs';

// Text that never reaches the page as UI: tool results and descriptions for
// AI clients (MCP and the voice model).
const NOT_UI = [/^src\/tools\//];

// Proper names that stay as written in every locale. src/services/aiProviders.js
// is shipped verbatim to the Worker and cannot carry an inline i18n-ignore
// comment; this exact list keeps the check active for any new string there.
const REVIEWED_CODE_COPY = new Map([
  ['src/services/aiProviders.js', [
    'Token Harbor',
    'Freebuff',
    'NVIDIA NIM',
    'OrcaRouter',
    'OpenRouter',
    'DeepSeek',
  ]],
]);

function withoutReviewedCode(file, issues) {
  const reviewed = [...(REVIEWED_CODE_COPY.get(file) ?? [])];
  return issues.filter(({ text }) => {
    const index = reviewed.indexOf(text);
    if (index < 0) return true;
    reviewed.splice(index, 1);
    return false;
  });
}

/**
 * Every message the code can ask for.
 * @returns {Map<string, {plural: boolean, one?: string, where: string}>}
 */
export function extractMessages() {
  const messages = new Map();
  const add = (text, where, plural = null) => {
    if (!text) return;
    const known = messages.get(text);
    if (known && Boolean(known.plural) !== Boolean(plural)) {
      throw new Error(
        `${where}: "${text}" is used both as plural and plain text (also ${known.where})`,
      );
    }
    if (!known)
      messages.set(text, { plural: Boolean(plural), one: plural?.one, where });
  };

  for (const file of sourceFiles()) {
    for (const message of scriptMessages(file, readSource(file)))
      add(message.key, message.where, message.plural ?? null);
  }

  for (const file of markupFiles()) {
    for (const message of markupMessages(file, readMarkup(file)))
      add(message.key, message.where);
  }
  return messages;
}

/**
 * data-i18n* in a Vue template: views translate with t() as they render, so
 * their text follows the locale; the attributes are for static page markup.
 * Reads the whole single-file component, so lines are the file's own.
 */
export function markedTemplate(file, source) {
  const start = source.indexOf('<template>');
  if (start === -1) return [];
  const end = source.lastIndexOf('</template>');
  // Comments and attribute values are blanked, keeping every offset.
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  const template = source
    .slice(0, end === -1 ? undefined : end)
    .replace(/<!--[\s\S]*?-->/g, blank);
  const found = [];
  const TAG = /<[a-zA-Z][\w-]*((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  TAG.lastIndex = start + '<template>'.length;
  for (let tag; (tag = TAG.exec(template));) {
    const attrs = tag[1].replace(/"[^"]*"|'[^']*'/g, blank);
    const offset = tag.index + tag[0].length - 1 - tag[1].length;
    for (const match of attrs.matchAll(
      /(?<=\s)(?::|v-bind:)?(data-i18n[\w-]*)(?=[\s=/]|$)/g,
    ))
      found.push({
        where: `${file}:${lineAt(source, offset + match.index)}`,
        text: `${match[1]}: use t() in a Vue template`,
      });
  }
  return found;
}

// The standalone ATLAS shell and its navigation links ship in French.
// Approve exact copy per file, once per occurrence. New text and attributes
// still go through the same review as the translated application.
const atlasCopy = new Map([
  ['src/ui/views/ContextView.vue', ['Consulter les sources ATLAS']],
  ['src/ui/views/BusinessChatView.vue', ['Ouvrir les missions ATLAS']],
  ['src/ui/views/SceneChromeView.vue', ['Ouvrir le globe ATLAS']],
  ['src/ui/views/CommandDockView.vue', ['Ouvrir le cockpit ATLAS']],
  ['src/ui/views/panels/CctvPanel.vue', ['Consulter les sources ATLAS']],
  ['src/ui/views/panels/GeoImport.vue', ['Ouvrir le globe ATLAS']],
  ['src/ui/views/panels/OfferPanel.vue', ['Ouvrir les missions ATLAS']],
  ['src/ui/views/panels/StreetLevelPanel.vue', ['Ouvrir le globe ATLAS']],
  ['src/ui/views/panels/WorldFeedsPanel.vue', ['Consulter les sources ATLAS']],
  ['index.html', [
    'aria-label="Globe interactif : glisser pour tourner, molette pour zoomer, sélectionner les points"',
    'ATLAS',
    'CE QUI S\'AFFICHE',
    'Choisir ce qui s\'affiche',
    'Une seule liste : couches, directs et sources. La recherche filtre et affiche ou masque.',
    'Mes données à afficher',
    'Tout activer',
    'Catalogue complet ↗',
    'Densité',
    'Essentiel',
    'Dense',
    'Max',
    'Géographie réelle simplifiée · signaux illustratifs.',
    'MON MONDE',
    'Votre espace privé',
    'Combinez les données publiques et vos propres informations.',
    'Distribution & ventes ↗',
    'Importer CSV / GeoJSON',
    'Afficher / masquer',
    'Enregistrer cette scène',
    'Démo locale, sans envoi de fichiers à un serveur.',
    'VOIR LA CARTE',
    'Voir la carte',
    'Changez de regard sans changer de page : les couches, le temps et les fiches restent en place.',
    '180 concepts de vues ↗',
    'ASSISTANT',
    'Parler à l\'assistant',
    'Il lit la zone affichée, la couche active et les données réelles de cette zone.',
    'Mesurer & explorer',
    'Assistant contextuel ↗',
    'Opportunités',
    'Dans le champ',
    'Comparer',
    'Exporter la scène',
    'Aide & gestes',
    'placeholder="Rechercher un lieu, une entreprise, une couche…"',
    'aria-label="Recherche globale"',
    'title="Assistant"',
    '✦ IA',
    'OBSERVATOIRE MONDIAL',
    'Europe · Atlantique',
    'Globe ATLAS',
    'Chargement de la scène…',
    'title="Zoom avant"',
    'title="Zoom arrière"',
    'title="Retour au globe"',
    'title="Rotation automatique"',
    'title="Plein écran"',
    'aria-label="Zoom avant"',
    'aria-label="Zoom arrière"',
    'aria-label="Retour au globe"',
    'aria-label="Rotation automatique"',
    'aria-label="Plein écran"',
    'GEOGRAPHIE · NATURAL EARTH',
    'METIER · DEMONSTRATION',
    'title="Lire la chronologie"',
    'aria-label="Lire la chronologie"',
    'aria-label="Mois de référence"',
    '2026 / DEMO',
    'Le monde est l’interface.',
    'Survolez les coins pour faire apparaître les commandes. Glissez le globe, zoomez, survolez un point pour lire son aperçu et cliquez pour épingler sa fiche. Ouvrez plusieurs ateliers sans quitter la scène.',
    'Sur écran tactile, touchez les boutons de coin et les points.',
    'ouvre la recherche,',
    'Échap',
    'ferme le dernier atelier. Les données importées sont conservées en mémoire pendant la session.',
    'Explorer',
  ]],
]);

export function unreviewedMarkup(file, html) {
  const issues = unmarkedMarkup(file, html);
  if (file === 'index.html' && !/<html\b[^>]*\slang="fr"/i.test(html)) {
    return [{ where: 'index.html:1', text: 'ATLAS requires lang="fr"' }, ...issues];
  }
  const reviewed = [...(atlasCopy.get(file) ?? [])];
  return issues.filter(({ text }) => {
    const index = reviewed.indexOf(text);
    if (index < 0) return true;
    reviewed.splice(index, 1);
    return false;
  });
}

/**
 * UI text that is not marked for translation: markup without data-i18n* and
 * string literals that reach the page without t(), tn() or msg().
 * Opt-outs: see unmarkedMarkup; in code, `// i18n-ignore` on or above the line.
 * @returns {{where: string, text: string}[]}
 */
export function findUnmarked() {
  const found = [];
  for (const file of markupFiles()) {
    found.push(...unreviewedMarkup(file, readMarkup(file)));
  }
  for (const file of trackedFiles('src/**/*.vue'))
    found.push(...markedTemplate(file, readSource(file)));
  for (const file of sourceFiles().filter(
    (name) => !NOT_UI.some((pattern) => pattern.test(name)),
  ))
    found.push(...withoutReviewedCode(file, unmarkedScript(file, readSource(file))));
  const seen = new Set();
  return found.filter(({ where, text }) => {
    const key = `${where}\0${text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
