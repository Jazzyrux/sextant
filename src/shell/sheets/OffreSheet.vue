<script setup>
import { msg } from '../../i18n/marker.js';
// The commercial offer, inside the application.
//
// Every price and every quota is read from `/api/billing/plans`, the answer the
// deployment compiled from `server/billing/plans.js` — the same table the
// product meters. Nothing here writes a price, a limit or a plan name.
import { computed, onMounted } from 'vue';
import { CreditCard } from 'lucide-vue-next';

import { ScrollArea } from '@/shell/ui/scroll-area';

import {
  error,
  loadSiteData,
  loading,
  off,
  plans,
  plansCurrency,
} from '../siteData.js';

defineProps({
  /** Heading of the sheet; the application passes the tab's own label. */
  title: { type: String, default: msg("L'offre") },
});

const numberFormat = new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 0,
});
const fmt = (value) => numberFormat.format(Number(value));

const price = (plan) => {
  if (plan.priceCents === null) return 'Sur devis';
  if (plan.priceCents === 0) return 'Gratuit';
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: plan.currency || plansCurrency.value || 'EUR',
    maximumFractionDigits: 0,
  }).format(plan.priceCents / 100);
};
const period = (plan) =>
  plan.priceCents === null || plan.priceCents === 0
    ? ''
    : plan.interval === 'year'
      ? '/an'
      : '/mois';

// Each quota carries its own singular, plural and unlimited wording: the table
// is French, so the agreement belongs to the label, not to a suffix.
const LIMITS = [
  {
    key: 'companies',
    one: 'fiche',
    many: 'fiches',
    unlimited: 'fiches illimitées',
  },
  {
    key: 'queries',
    one: 'question',
    many: 'questions',
    unlimited: 'questions illimitées',
  },
  {
    key: 'studies',
    one: 'étude',
    many: 'études',
    unlimited: 'études illimitées',
  },
  {
    key: 'aiCalls',
    one: 'appel IA',
    many: 'appels IA',
    unlimited: 'appels IA illimités',
  },
  {
    key: 'sources',
    one: 'source',
    many: 'sources',
    unlimited: 'sources illimitées',
  },
  { key: 'seats', one: 'siège', many: 'sièges', unlimited: 'sièges illimités' },
];
const quotas = (plan) =>
  LIMITS.map(({ key, one, many, unlimited }) => {
    const value = plan.limits?.[key];
    if (value === null) return unlimited;
    if (value === undefined) return null;
    return `${fmt(value)} ${value === 1 ? one : many}`;
  })
    .filter(Boolean)
    .join(' · ');

const currency = computed(
  () => plans.value[0]?.currency || plansCurrency.value || 'EUR',
);

onMounted(() => {
  loadSiteData();
});
</script>

<template>
  <section class="sheet-shell">
    <header class="sheet-head">
      <div class="min-w-0">
        <h2 class="sheet-title truncate">{{ title }}</h2>
        <p class="sheet-meta truncate">
          <template v-if="plans.length">
            {{ plans.length }} plans · {{ currency }}
          </template>
          <template v-else>Les plans du produit</template>
        </p>
      </div>
      <CreditCard class="size-4 shrink-0 text-muted-foreground" />
    </header>

    <p v-if="off.plans" class="sheet-meta px-3 pb-3">
      Catalogue non servi sur cette adresse : {{ off.plans }}
    </p>
    <p v-else-if="error" class="sheet-meta px-3 pb-3">
      Catalogue non servi : {{ error }}
    </p>
    <p v-else-if="loading && !plans.length" class="sheet-meta px-3 pb-3">
      Chargement de l'offre…
    </p>

    <ScrollArea class="sheet-scroll">
      <ul v-if="plans.length" class="sheet-rows">
        <li v-for="plan in plans" :key="plan.id" class="sheet-row items-start">
          <CreditCard class="sheet-row-icon mt-0.5 size-4" />
          <span class="min-w-0">
            <span class="sheet-row-label">{{ plan.name }}</span>
            <span class="sheet-row-meta">{{ plan.tagline }}</span>
            <span class="sheet-row-meta">{{ quotas(plan) }}</span>
          </span>
          <span class="shrink-0 text-right">
            <span class="sheet-row-label tabular-nums">{{ price(plan) }}</span>
            <span class="sheet-row-meta">{{ period(plan) }}</span>
          </span>
        </li>
      </ul>
    </ScrollArea>
  </section>
</template>
