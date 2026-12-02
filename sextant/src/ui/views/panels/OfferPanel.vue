<script setup>
import { onMounted, ref } from 'vue';

// The commercial offer, inside the app rather than on a separate site.
// Every number comes from `/api/billing/plans`, which reads the same table the
// product enforces (`server/billing/plans.js`): prices, quotas and features
// cannot drift from what Sextant actually applies.

const plans = ref([]);
const error = ref(null);
const loading = ref(true);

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
      ? '/an'
      : '/mois';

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
  <div class="offer-panel">
    <p class="offer-note">
      Les plans, quotas et fonctions ci-dessous sont lus à l'exécution sur
      <code>/api/billing/plans</code>, la table que le produit applique. Aucun
      chiffre n'est recopié à la main.
    </p>

    <p v-if="loading" class="offer-status">Chargement de l'offre…</p>
    <p v-else-if="error" class="offer-status offer-status--error">
      Offre indisponible : {{ error }}
    </p>

    <article
      v-for="plan in plans"
      v-else
      :key="plan.id"
      class="offer-plan"
      :class="{ 'offer-plan--featured': plan.id === 'business' }"
      :data-plan-id="plan.id"
    >
      <header class="offer-plan-head">
        <p class="offer-plan-name">{{ plan.name }}</p>
        <p class="offer-plan-price">
          {{ price(plan) }}<span class="offer-plan-period">{{ period(plan) }}</span>
        </p>
        <p class="offer-plan-tagline">{{ plan.tagline }}</p>
      </header>

      <ul class="offer-plan-limits">
        <li v-for="limit in LIMITS" :key="limit[0]">
          {{ limitLine(plan, limit) }}
        </li>
      </ul>

      <ul class="offer-plan-features">
        <li v-for="feature in plan.features" :key="feature">{{ feature }}</li>
      </ul>

      <p v-if="plan.missing?.length" class="offer-plan-missing">
        Sans : {{ plan.missing.join(', ') }}
      </p>

      <a class="offer-plan-cta" :href="mailto(plan)">{{ plan.cta }}</a>
    </article>
  </div>
</template>

<style scoped>
.offer-panel {
  display: grid;
  gap: 10px;
}
.offer-note,
.offer-status {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: var(--muted, #7f9aae);
}
.offer-status--error {
  color: var(--alert, #ff5a6a);
}
.offer-plan {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--line, rgba(94, 234, 214, 0.18));
  border-radius: 10px;
  background: rgba(8, 18, 30, 0.6);
}
.offer-plan--featured {
  border-color: rgba(56, 254, 220, 0.45);
}
.offer-plan-head {
  display: grid;
  gap: 2px;
}
.offer-plan-name {
  margin: 0;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #eafcff;
}
.offer-plan-price {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--accent, #38fedc);
}
.offer-plan-period {
  font-size: 11px;
  font-weight: 400;
  color: var(--muted, #7f9aae);
}
.offer-plan-tagline {
  margin: 0;
  font-size: 11.5px;
  color: #a9c3d3;
}
.offer-plan-limits,
.offer-plan-features {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 3px;
  font-size: 11.5px;
}
.offer-plan-limits li {
  color: #cfe6f2;
}
.offer-plan-features li {
  color: var(--muted, #7f9aae);
}
.offer-plan-features li::before {
  content: '· ';
}
.offer-plan-missing {
  margin: 0;
  font-size: 11px;
  color: #8a7f5c;
}
.offer-plan-cta {
  justify-self: start;
  padding: 5px 10px;
  border: 1px solid rgba(56, 254, 220, 0.45);
  border-radius: 999px;
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--accent, #38fedc);
  text-decoration: none;
}
.offer-plan-cta:hover,
.offer-plan-cta:focus-visible {
  background: rgba(56, 254, 220, 0.12);
}
</style>
