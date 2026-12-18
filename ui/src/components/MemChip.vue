<script setup lang="ts">
import { computed } from "vue";
import { fmtBytes, fmtPct } from "../format";

const props = defineProps<{ peak?: number; limit?: number }>();
const ratio = computed(() => (props.peak && props.limit && props.limit > 0 ? props.peak / props.limit : null));
const tone = computed(() => (ratio.value === null ? "" : ratio.value >= 0.9 ? "server" : ratio.value >= 0.7 ? "client" : ""));
</script>

<template>
  <span v-if="!peak" class="muted">–</span>
  <span v-else class="chip mono" :class="tone" data-testid="mem-chip"
    :title="ratio !== null ? `${fmtPct(ratio)} of memory_limit (${fmtBytes(limit!)})` : limit === -1 ? 'memory_limit is unlimited' : ''">
    {{ fmtBytes(peak) }}<span v-if="ratio !== null" class="muted"> · {{ fmtPct(ratio) }}</span>
  </span>
</template>
