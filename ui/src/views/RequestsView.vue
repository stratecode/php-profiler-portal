<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { filters, get, type RequestRow } from "../api";
import { fmtInt } from "../format";
import RequestsTable from "../components/RequestsTable.vue";

const rows = ref<RequestRow[]>([]);
const total = ref(0);
const sort = ref<"ts" | "wall_ns" | "mem">("ts");
const errorKind = ref("");
const minMs = ref(0);
const method = ref("");
const status = ref("");
const route = ref(String(useRoute().query.route ?? ""));
const page = ref(0);
const LIMIT = 50;
const error = ref("");

async function load() {
  try {
    const r = await get<{ total: number; requests: RequestRow[] }>("/requests", { sort: sort.value, min_ms: minMs.value, method: method.value, status: status.value, route: route.value, error: errorKind.value, limit: LIMIT, offset: page.value * LIMIT });
    rows.value = r.requests; total.value = r.total; error.value = "";
  } catch (e) { error.value = (e as Error).message; }
}
load();
watch([sort, minMs, method, status, route, errorKind, page], load);
watch([sort, minMs, method, status, route, errorKind], () => (page.value = 0));
watch(() => filters.tick, () => page.value === 0 && load());
const pages = computed(() => Math.max(1, Math.ceil(total.value / LIMIT)));
</script>

<template>
  <h1>Requests <span class="muted">({{ fmtInt(total) }})</span></h1>
  <div class="toolbar">
    <label class="muted">Sort <select v-model="sort"><option value="ts">most recent</option><option value="wall_ns">slowest</option><option value="mem">most memory</option></select></label>
    <label class="muted">Min ms <input type="number" min="0" v-model.number="minMs" style="width:80px" /></label>
    <label class="muted">Method <select v-model="method"><option value="">all</option><option v-for="m in ['GET','POST','PUT','PATCH','DELETE']" :key="m" :value="m">{{ m }}</option></select></label>
    <label class="muted">Status <select v-model="status" data-testid="status-filter"><option value="">all</option><option value="2xx">2xx</option><option value="3xx">3xx</option><option value="4xx">4xx</option><option value="5xx">5xx</option></select></label>
    <label class="muted">Fatals <select v-model="errorKind" data-testid="error-filter"><option value="">all</option><option value="fatal">any fatal</option><option value="oom">out of memory</option></select></label>
    <span v-if="route" class="chip mono" title="route filter">{{ route }} <a href="#" @click.prevent="route = ''">×</a></span>
    <span style="flex:1" />
    <button :disabled="page === 0" @click="page--">‹</button>
    <span class="muted">{{ page + 1 }} / {{ pages }}</span>
    <button :disabled="page + 1 >= pages" @click="page++">›</button>
  </div>
  <p v-if="error" class="err">{{ error }}</p>
  <div class="panel"><RequestsTable :rows="rows" show-loss /></div>
</template>
