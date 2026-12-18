<script setup lang="ts">
import { ref, watch } from "vue";
import { filters, get, type RouteRow } from "../api";
import RoutesTable from "../components/RoutesTable.vue";

const rows = ref<RouteRow[]>([]);
const sort = ref("requests");
const method = ref("");
const q = ref("");
const error = ref("");
let t: ReturnType<typeof setTimeout>;

async function load() {
  try { rows.value = (await get<{ routes: RouteRow[] }>("/routes", { sort: sort.value, method: method.value, q: q.value, limit: 200 })).routes; error.value = ""; }
  catch (e) { error.value = (e as Error).message; }
}
load();
watch([sort, method], load);
watch(q, () => { clearTimeout(t); t = setTimeout(load, 250); });
watch(() => filters.tick, load);
</script>

<template>
  <h1>HTTP calls</h1>
  <p class="muted">Requests grouped by method and route. <span title="Grouped by normalising the path: the app did not report a route template">~</span> = grouped by normalising ids/UUIDs in the path because the app did not report a route template.</p>
  <div class="toolbar">
    <input v-model="q" placeholder="filter by route…" style="width:260px" data-testid="route-filter" />
    <label class="muted">Method
      <select v-model="method"><option value="">all</option><option v-for="m in ['GET','POST','PUT','PATCH','DELETE']" :key="m" :value="m">{{ m }}</option></select>
    </label>
    <label class="muted">Sort
      <select v-model="sort" data-testid="route-sort">
        <option value="requests">most used</option><option value="p95_ns">slowest p95</option>
        <option value="errors">most 5xx</option><option value="error_rate">highest error rate</option><option value="total_ns">most total time</option>
      </select>
    </label>
  </div>
  <p v-if="error" class="err">{{ error }}</p>
  <div class="panel"><RoutesTable :rows="rows" /></div>
</template>
