<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { filters, get, type RequestRow } from "../api";
import { fmtInt } from "../format";
import RequestsTable from "../components/RequestsTable.vue";

const rows = ref<RequestRow[]>([]);
const total = ref(0);
const sort = ref<"ts" | "wall_ns">("ts");
const minMs = ref(0);
const page = ref(0);
const LIMIT = 50;
const error = ref("");

async function load() {
  try {
    const r = await get<{ total: number; requests: RequestRow[] }>("/requests", { sort: sort.value, min_ms: minMs.value, limit: LIMIT, offset: page.value * LIMIT });
    rows.value = r.requests; total.value = r.total; error.value = "";
  } catch (e) { error.value = (e as Error).message; }
}
load();
watch([sort, minMs, page], load);
watch(sort, () => (page.value = 0)); watch(minMs, () => (page.value = 0));
watch(() => filters.tick, () => page.value === 0 && load());
const pages = computed(() => Math.max(1, Math.ceil(total.value / LIMIT)));
</script>

<template>
  <h1>Requests <span class="muted">({{ fmtInt(total) }})</span></h1>
  <div class="toolbar">
    <label class="muted">Sort <select v-model="sort"><option value="ts">most recent</option><option value="wall_ns">slowest</option></select></label>
    <label class="muted">Min ms <input type="number" min="0" v-model.number="minMs" style="width:80px" /></label>
    <span style="flex:1" />
    <button :disabled="page === 0" @click="page--">‹</button>
    <span class="muted">{{ page + 1 }} / {{ pages }}</span>
    <button :disabled="page + 1 >= pages" @click="page++">›</button>
  </div>
  <p v-if="error" class="err">{{ error }}</p>
  <div class="panel"><RequestsTable :rows="rows" show-loss /></div>
</template>
