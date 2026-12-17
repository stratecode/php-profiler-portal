<script setup lang="ts">
defineProps<{ label: string; value: string; hint?: string; tone?: "good" | "warn" | "bad" }>();
</script>
<template>
  <div class="panel kpi" :data-testid="'kpi-' + label.toLowerCase().replace(/\W+/g, '-')">
    <div class="muted lbl">{{ label }}</div>
    <div class="val" :class="tone">{{ value }}</div>
    <div v-if="hint" class="muted hint">{{ hint }}</div>
  </div>
</template>
<style scoped>
.lbl { font-size: 12px; } .val { font-size: 24px; font-weight: 600; margin: 2px 0; font-variant-numeric: tabular-nums; }
.hint { font-size: 12px; } .good { color: var(--good); } .warn { color: var(--warn); } .bad { color: var(--bad); }
</style>
