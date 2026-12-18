<script setup lang="ts">
import { CAT_COLOR, CAT_HELP } from "../categories";
import { fmtNs, fmtPct } from "../format";

defineProps<{ categories: { key: string; label: string; self_ns: number; share: number }[]; compact?: boolean }>();
</script>

<template>
  <div class="catbar" :class="{ compact }" data-testid="cat-bar">
    <div class="track" role="img" :aria-label="categories.filter((c) => c.self_ns).map((c) => `${c.label} ${fmtPct(c.share)}`).join(', ')">
      <i v-for="c in categories.filter((c) => c.self_ns > 0)" :key="c.key" :data-cat="c.key"
        :style="{ width: c.share * 100 + '%', background: CAT_COLOR[c.key] }"
        :title="`${c.label}: ${fmtNs(c.self_ns)} (${fmtPct(c.share)})\n${CAT_HELP[c.key]}`" />
    </div>
    <ul v-if="!compact" class="legend">
      <li v-for="c in categories" :key="c.key" :class="{ zero: !c.self_ns }" :data-cat="c.key" :title="CAT_HELP[c.key]">
        <b :style="{ background: CAT_COLOR[c.key] }" /> {{ c.label }}
        <span class="mono">{{ fmtNs(c.self_ns) }} · {{ fmtPct(c.share) }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.track { display: flex; height: 22px; border-radius: 5px; overflow: hidden; background: var(--panel2); }
.compact .track { height: 10px; }
.track i { display: block; height: 100%; min-width: 2px; }
.legend { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 13px; }
.legend li.zero { opacity: .4; }
.legend b { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 4px; }
.legend .mono { color: var(--muted); margin-left: 4px; }
</style>
