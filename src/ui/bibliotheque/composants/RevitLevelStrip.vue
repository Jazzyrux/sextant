<script>
export const meta = {
  description:
    'Les niveaux du modèle Revit, avec leur élévation publiée et le nombre de volumes à ce niveau ; un seul niveau actif à la fois.',
};
</script>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  niveaux: { type: Array, default: () => [] },
  /** `null` means every level. */
  modelValue: { type: String, default: null },
  comptes: { type: Object, default: () => ({}) },
});
const emit = defineEmits(['update:modelValue']);

const total = computed(() =>
  Object.values(props.comptes).reduce(
    (somme, nombre) => somme + Number(nombre || 0),
    0,
  ),
);

const elevation = (niveau) =>
  niveau.elevation == null
    ? null
    : `${Math.round(niveau.elevation * 100) / 100} m`;

function choisir(niveau) {
  emit('update:modelValue', niveau);
}
</script>

<template>
  <div
    v-if="niveaux.length"
    class="revit-niveaux bib-contrat bib-rangee"
    role="group"
    aria-label="Niveaux du modèle"
  >
    <button
      type="button"
      class="revit-niveaux__puce"
      :class="{ 'revit-niveaux__puce--actif': modelValue === null }"
      :aria-pressed="modelValue === null"
      data-revit-niveau="tous"
      @click="choisir(null)"
    >
      Tous · <b>{{ total }}</b>
    </button>
    <button
      v-for="niveau in niveaux"
      :key="niveau.nom"
      type="button"
      class="revit-niveaux__puce"
      :class="{ 'revit-niveaux__puce--actif': modelValue === niveau.nom }"
      :aria-pressed="modelValue === niveau.nom"
      :data-revit-niveau="niveau.nom"
      @click="choisir(niveau.nom)"
    >
      {{ niveau.nom }} · <b>{{ comptes[niveau.nom] ?? 0 }}</b>
      <span v-if="elevation(niveau)" class="revit-niveaux__elev"
        >· {{ elevation(niveau) }}</span
      >
    </button>
  </div>
</template>

<style scoped>
.revit-niveaux {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  min-width: 0;
}

.revit-niveaux__puce {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-height: 30px;
  padding: 4px 10px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-pill);
  background: var(--surface-fill);
  color: var(--text-muted);
  font: inherit;
  font-size: 12px;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
}

.revit-niveaux__puce b {
  color: var(--text-body);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.revit-niveaux__puce--actif {
  border-color: var(--accent-fill);
  background: var(--accent-fill);
  color: var(--text-on-accent);
}

.revit-niveaux__puce--actif b {
  color: var(--text-on-accent);
}

.revit-niveaux__elev {
  font-size: 10px;
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
}

.revit-niveaux__puce:focus-visible {
  outline: var(--focus-ring-width) solid var(--accent-fill);
  outline-offset: 2px;
}
</style>
