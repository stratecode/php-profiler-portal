<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { filters, get, type FnRow } from "../api";
import FnTable from "../components/FnTable.vue";

const rows = ref<FnRow[]>([]);
const sort = ref("self_ns");
const q = ref("");
const error = ref("");
let t: ReturnType<typeof setTimeout>;

async function load() {
  try { rows.value = (await get<{ functions: FnRow[] }>("/functions", { sort: sort.value, q: q.value, limit: 200 })).functions; error.value = ""; }
  catch (e) { error.value = (e as Error).message; }
}
load();
watch(sort, load);
watch(q, () => { clearTimeout(t); t = setTimeout(load, 250); });
watch(() => filters.tick, load);
const total = computed(() => Math.max(1, ...rows.value.map((r) => r.incl_ns)));
</script>

<template>
  <h1>Functions</h1>
  <div class="toolbar">
    <input v-model="q" placeholder="filter by name…" style="width:280px" data-testid="fn-filter" />
    <label class="muted">Sort
      <select v-model="sort"><option value="self_ns">self time</option><option value="incl_ns">inclusive time</option><option value="requests">requests</option></select>
    </label>
  </div>
  <p v-if="error" class="err">{{ error }}</p>
  <div class="panel"><FnTable :rows="rows" :total="total" show-requests /></div>
</template>
