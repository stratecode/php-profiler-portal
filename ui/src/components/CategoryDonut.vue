<script setup lang="ts">
import { computed } from "vue";
import { CAT_COLOR } from "../categories";
import { fmtNs, fmtPct } from "../format";

const props = defineProps<{ categories: { key: string; label: string; self_ns: number; share: number }[]; total: number }>();
// r = 100 / (2π), so the circumference is exactly 100 and dash lengths are percentages.
const R = 15.9155;
const slices = computed(() => {
  let acc = 0;
  return props.categories
    .filter((c) => c.self_ns > 0)
    .map((c) => {
      const s = { ...c, len: c.share * 100, off: -acc };
      acc += c.share * 100;
      return s;
    });
});
</script>

<template>
  <svg viewBox="0 0 42 42" class="donut" data-testid="cat-donut" role="img"
    :aria-label="slices.map((s) => `${s.label} ${fmtPct(s.share)}`).join(', ')">
    <circle cx="21" cy="21" :r="R" fill="none" stroke="var(--panel2)" stroke-width="6" />
    <circle v-for="s in slices" :key="s.key" :data-cat="s.key" cx="21" cy="21" :r="R" fill="none"
      :stroke="CAT_COLOR[s.key]" stroke-width="6" :stroke-dasharray="`${Math.max(0, s.len - 0.4)} ${100 - Math.max(0, s.len - 0.4)}`"
      :stroke-dashoffset="s.off + 25" transform-origin="21 21">
      <title>{{ s.label }}: {{ fmtNs(s.self_ns) }} ({{ fmtPct(s.share) }})</title>
    </circle>
    <text x="21" y="20.5" text-anchor="middle" class="big">{{ fmtNs(total) }}</text>
    <text x="21" y="25.5" text-anchor="middle" class="small">measured</text>
  </svg>
</template>

<style scoped>
.donut { width: 168px; height: 168px; flex: none; }
.big { font: 600 4.4px var(--mono); fill: var(--text); }
.small { font: 2.8px system-ui, sans-serif; fill: var(--muted); }
</style>
