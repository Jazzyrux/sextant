import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  formatPrice,
  planCatalog,
  METRICS,
  PLAN_ORDER,
} from '../server/billing/plans.js';
import { intelligenceCatalog } from '../services/starnet/agents/specialists.js';
import { ATLAS_INDICATORS } from '../src/layers/atlas/indicators.js';

/**
 * Build the commercial site from the same plan table the API enforces.
 *
 * Prices and quotas are therefore unable to drift between the page and the
 * product: changing a plan in `server/billing/plans.js` and rebuilding is the
 * only way to publish a new one. Output is static — no server needed to host it.
 */

const ROOT = process.cwd();
const TEMPLATE = join(ROOT, 'site/template.html');
const OUT_DIR = join(ROOT, 'site/public');
const CONTACT = process.env.SITE_CONTACT || 'contact@sextant.app';
const HUB = (process.env.HUB_URL || 'http://127.0.0.1:4310').replace(/\/+$/, '');

/** Les chiffres du modèle viennent de sa carte, jamais d'une copie dans la page. */
const SECTOR_CARD = JSON.parse(
  readFileSync(join(ROOT, 'services/starnet/agents/models/sector-model.json'), 'utf8'),
);
const percent = (value) =>
  Number.isFinite(Number(value))
    ? (Number(value) * 100).toFixed(1).replace('.', ',')
    : '—';

const escape = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function planCard(plan) {
  const contactHref = `mailto:${CONTACT}?subject=${encodeURIComponent(
    plan.contact ? 'Sextant — parler à un humain' : `Sextant — ${plan.name}`,
  )}`;
  const featured = plan.id === 'business' ? ' plan--featured' : '';
  const price =
    plan.priceCents === null
      ? 'Sur devis'
      : formatPrice(plan.priceCents, plan.interval);
  const suffix =
    plan.priceCents === null || plan.priceCents === 0
      ? ''
      : `<span class="plan-period">/${plan.interval === 'year' ? 'an' : 'mois'}</span>`;
  const limits = [
    plan.limits.companies === null
      ? 'Fiches illimitées*'
      : `${plan.limits.companies.toLocaleString('fr-FR')} fiches`,
    plan.limits.queries === null
      ? 'Questions illimitées*'
      : `${plan.limits.queries.toLocaleString('fr-FR')} questions`,
    plan.limits.studies === null
      ? 'Études illimitées*'
      : `${plan.limits.studies.toLocaleString('fr-FR')} études`,
    plan.limits.aiCalls === null
      ? 'Modèle IA inclus*'
      : plan.limits.aiCalls === 0
        ? 'Sans modèle IA'
        : `${plan.limits.aiCalls.toLocaleString('fr-FR')} appels IA`,
    plan.limits.sources === null
      ? 'Sources illimitées*'
      : `${plan.limits.sources} source(s)`,
    plan.limits.seats === null
      ? 'Sièges illimités*'
      : `${plan.limits.seats} siège(s)`,
  ];
  return `<article class="plan${featured}" id="plan-${escape(plan.id)}">
  <header class="plan-head">
    <p class="plan-name">${escape(plan.name)}</p>
    <p class="plan-price">${escape(price)}${suffix}</p>
    <p class="plan-tagline">${escape(plan.tagline)}</p>
  </header>
  <ul class="plan-limits">
    ${limits.map((line) => `<li>${escape(line)}</li>`).join('\n    ')}
  </ul>
  <ul class="plan-features">
    ${plan.features.map((line) => `<li>${escape(line)}</li>`).join('\n    ')}
  </ul>
  ${plan.missing.length ? `<p class="plan-missing">Sans : ${escape(plan.missing.join(', '))}</p>` : ''}
  <a class="button${plan.id === 'business' ? '' : ' button--ghost'}" href="${escape(contactHref)}">${escape(plan.cta)}</a>
</article>`;
}

function limitRows() {
  return Object.entries(METRICS)
    .map(([metric, meta]) => {
      const cells = PLAN_ORDER.map((id) => {
        const plan = planCatalog().find((entry) => entry.id === id);
        const value = plan.limits[metric];
        return `<td>${value === null ? 'fair use' : value.toLocaleString('fr-FR')}</td>`;
      }).join('');
      return `<tr><th scope="row">${escape(meta.label)}</th>${cells}</tr>`;
    })
    .join('\n              ');
}

function intelligenceCards() {
  const intelligence = intelligenceCatalog();
  const items = [
    intelligence.base,
    ...intelligence.items.filter((item) => item.status === 'production'),
  ];
  const labels = new Map(
    intelligence.items.map((item) => [item.id, item.label]),
  );
  const cards = items.map(
    (item) => `<article class="plan" id="intelligence-${escape(item.id)}">
  <header class="plan-head">
    <p class="plan-name">${escape(item.label)}</p>
    <p class="plan-price">${escape(formatPrice(item.priceCents))}</p>
    <p class="plan-tagline">${escape(item.pitch || 'Le modèle sectoriel général, socle de toutes les intelligences.')}</p>
  </header>
  <ul class="plan-limits">
    ${
      item.id === 'sector'
        ? `<li>Exactitude ${Math.round((item.metrics?.accuracy || 0) * 100)} % · macro-F1 ${Math.round((item.metrics?.macroF1 || 0) * 100)} %</li>
           <li>Baseline ${Math.round((item.metrics?.majorityBaseline || 0) * 100)} %</li>`
        : item.metrics
          ? `<li>F1 ${Math.round(item.metrics.f1 * 100)} % · précision ${Math.round(item.metrics.precision * 100)} %</li>
           <li>Rappel ${Math.round(item.metrics.recall * 100)} %</li>`
          : '<li>Détecteur en cours de validation</li>'
    }
  </ul>
  <a class="button button--ghost" href="mailto:${escape(CONTACT)}?subject=${encodeURIComponent(`Sextant — intelligence ${item.label}`)}">Demander l’accès</a>
</article>`,
  );
  const bundles = intelligence.bundles.map(
    (bundle) => `<article class="plan" id="${escape(bundle.id)}">
  <header class="plan-head">
    <p class="plan-name">${escape(bundle.label)}</p>
    <p class="plan-price">${escape(formatPrice(bundle.priceCents))}</p>
    <p class="plan-tagline">${escape(bundle.pitch)}</p>
  </header>
  <ul class="plan-limits">
    <li>${bundle.items.map((id) => escape(labels.get(id) || id)).join(' · ')}</li>
  </ul>
  <a class="button button--ghost" href="mailto:${escape(CONTACT)}?subject=${encodeURIComponent(`Sextant — ${bundle.label}`)}">Demander le lot</a>
</article>`,
  );
  return [...cards, ...bundles].join('\n        ');
}

const catalog = planCatalog();
const headers = catalog
  .map((plan) => `<th scope="col">${escape(plan.name)}</th>`)
  .join('\n                ');
const html = readFileSync(TEMPLATE, 'utf8')
  .replace('{{PLANS}}', catalog.map(planCard).join('\n        '))
  .replace('{{INTELLIGENCES}}', intelligenceCards())
  .replace('{{PLAN_HEADERS}}', headers)
  .replace('{{LIMIT_ROWS}}', limitRows())
  .replaceAll('{{CONTACT}}', escape(CONTACT))
  .replaceAll('{{HUB}}', escape(HUB))
  .replace('{{NB_ROWS}}', Number(SECTOR_CARD.rows?.train || 0).toLocaleString('fr-FR'))
  .replace('{{NB_ACCURACY}}', percent(SECTOR_CARD.metrics?.accuracy))
  .replace('{{NB_MACRO_F1}}', percent(SECTOR_CARD.metrics?.macroF1))
  .replace('{{NB_BASELINE}}', percent(SECTOR_CARD.metrics?.majorityBaseline))
  .replace(
    '{{UPDATED}}',
    new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(new Date()),
  );

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'index.html'), html);

// La page des données est servie telle quelle : son adresse de hub est écrite
// au build, pour qu'elle ne dépende pas du poste où le fichier a été écrit.
const donneesPath = join(OUT_DIR, 'donnees.html');
writeFileSync(
  donneesPath,
  readFileSync(donneesPath, 'utf8').replace(
    /(<meta\s+name="sextant-hub"\s+content=")[^"]*(")/,
    `$1${HUB}$2`,
  ),
);

// Le site ne publie plus aucune donnée : /donnees interroge le hub (HUB_URL),
// qui seul connaît les connexions et exécute les compteurs. Le build n'écrit
// donc que ce qui décrit l'offre commerciale, pas l'état des bases.
writeFileSync(
  join(OUT_DIR, 'plans.json'),
  `${JSON.stringify({ updated: new Date().toISOString(), currency: 'EUR', plans: catalog }, null, 2)}\n`,
);
writeFileSync(join(OUT_DIR, 'robots.txt'), 'User-agent: *\nAllow: /\n');
console.log(
  `site built: ${OUT_DIR} (${catalog.length} plans, ${ATLAS_INDICATORS.length} atlas indicators, contact ${CONTACT})`,
);
void dirname;
