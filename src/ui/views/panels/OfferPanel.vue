<script setup>
import { onMounted, ref } from 'vue';

import { t } from '../../../i18n/index.js';
import {
  ensureSiteRoutes,
  routeDisabled,
  routeReason,
} from '../../../tools/siteRoutes.js';
// The card is imported directly: this panel is always mounted, and a registry
// lookup would throw where `import.meta.glob` does not exist (node --test).
import Carte from '../../bibliotheque/composants/CarteBibliotheque.vue';

// The commercial offer, inside the app rather than on a separate site.
// Every number comes from `/api/billing/plans`, which reads the same table the
// product enforces (`server/billing/plans.js`): prices, quotas and features
// cannot drift from what Sextant actually applies.
//
// Each plan is a card from the front-end library: the card owns its frame, its
// header and its wrapping, so a plan never paints outside the panel and reads
// the same in a 300px rail and in a 390px sheet.

const plans = ref([]);
const error = ref(null);
const loading = ref(true);
// A route this edition does not expose: a reason, never a request.
const disabled = ref(null);

const numberFormat = new Intl.NumberFormat('fr-FR');
const CONTACT = 'contact@sextant.app';

const price = (plan) => {
  if (plan.priceCents === null) return 'Sur devis';
  if (plan.priceCents === 0) return 'Gratuit';
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: plan.currency || 'EUR',
    maximumFractionDigits: 0,
  }).format(plan.priceCents / 100);
};
const period = (plan) =>
  plan.priceCents === null || plan.priceCents === 0
    ? ''
    : plan.interval === 'year'
      ? ' / an'
      : ' / mois';

const LIMITS = [
  ['companies', 'fiches', 'fiches'],
  ['queries', 'questions', 'questions'],
  ['studies', 'études', 'études'],
  ['aiCalls', 'appels IA', 'appels IA'],
  ['sources', 'source', 'sources'],
  ['seats', 'siège', 'sièges'],
];

const limitLine = (plan, [key, one, many]) => {
  const value = plan.limits?.[key];
  if (value === null) return `illimité (${many})`;
  if (key === 'aiCalls' && value === 0) return 'sans modèle IA';
  return `${numberFormat.format(value)} ${value > 1 ? many : one}`;
};

const mailto = (plan) =>
  `mailto:${CONTACT}?subject=${encodeURIComponent(`Sextant — ${plan.name}`)}`;

async function load() {
  loading.value = true;
  await ensureSiteRoutes();
  if (routeDisabled('/api/billing/plans')) {
    disabled.value = routeReason('/api/billing/plans');
    plans.value = [];
    error.value = null;
    loading.value = false;
    return;
  }
  disabled.value = null;
  try {
    const response = await fetch('/api/billing/plans', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(body.error || `HTTP ${response.status}`);
    plans.value = Array.isArray(body.plans) ? body.plans : [];
    error.value = null;
  } catch (failure) {
    error.value = failure.message;
    plans.value = [];
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="offer-panel bib-contrat">
    <p class="offer-note">
      {{ t("Les plans, quotas et fonctions ci-dessous sont lus à l'exécution sur") }}
      <code>/api/billing/plans</code>{{ t(", la table que le produit applique. Aucun chiffre n'est recopié à la main.") }}
    </p>

    <p v-if="loading" class="offer-status">{{ t("Chargement de l'offre…") }}</p>
    <p v-else-if="disabled" class="offer-status offer-status--error">
      {{ t("Catalogue non exposé sur cette adresse :") }} {{ disabled }}
    </p>
    <p v-else-if="error" class="offer-status offer-status--error">
      {{ t('Catalogue non servi :') }} {{ error }}
    </p>

    <template v-else>
      <Carte
        v-for="plan in plans"
        :key="plan.id"
        :titre="plan.name"
        :meta="`${price(plan)}${period(plan)}`"
        :ton="plan.id === 'business' ? 'accent' : 'neutre'"
        :data-plan-id="plan.id"
      >
        <p class="offer-plan-tagline">{{ plan.tagline }}</p>
        <ul class="offer-plan-limits">
          <li v-for="limit in LIMITS" :key="limit[0]">
            {{ limitLine(plan, limit) }}
          </li>
        </ul>
        <ul class="offer-plan-features">
          <li v-for="feature in plan.features" :key="feature">{{ feature }}</li>
        </ul>
        <p v-if="plan.missing?.length" class="offer-plan-missing">
          {{ t('Sans :') }} {{ plan.missing.join(', ') }}
        </p>
        <template #actions>
          <a class="offer-plan-cta" :href="mailto(plan)">{{ plan.cta }}</a>
        </template>
      </Carte>
    </template>
  </div>
</template>

<style scoped>
/* The root keeps the library contract; the panel only adds the plan's own
   text, in semantic tokens so the cards are readable in both themes (the old
   #eafcff on a light card was invisible). */
.offer-panel {
  inline-size: 100%;
  max-inline-size: 100%;
  min-inline-size: 0;
  box-sizing: border-box;
}

.offer-note,
.offer-status {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: var(--text-muted);
}

.offer-status--error {
  color: var(--state-danger);
}

.offer-plan-tagline {
  margin: 0 0 6px;
  font-size: 12px;
  color: var(--text-body);
}

.offer-plan-limits,
.offer-plan-features {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 3px;
  font-size: 11.5px;
  line-height: 1.4;
}

.offer-plan-limits li {
  color: var(--text-body);
}

.offer-plan-features li {
  color: var(--text-muted);
}

.offer-plan-features li::before {
  content: '· ';
}

.offer-plan-missing {
  margin: 6px 0 0;
  font-size: 11px;
  color: var(--text-muted);
}

.offer-plan-cta {
  justify-self: start;
  padding: 5px 12px;
  border: 1px solid var(--hairline-strong);
  border-radius: var(--radius-pill);
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--accent-ink);
  text-decoration: none;
}

.offer-plan-cta:hover,
.offer-plan-cta:focus-visible {
  background: var(--surface-fill-hover);
}
</style>
