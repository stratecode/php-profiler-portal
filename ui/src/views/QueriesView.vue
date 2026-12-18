<script setup lang="ts">
import { ref, watch } from "vue";
import { filters, get, type SqlQuery } from "../api";
import SqlTable from "../components/SqlTable.vue";

const rows = ref<SqlQuery[]>([]);
const sort = ref("total_ns");
const kind = ref("");
const repeated = ref(false);
const q = ref("");
const error = ref("");
let t: ReturnType<typeof setTimeout>;

async function load() {
  try {
    rows.value = (await get<{ queries: SqlQuery[] }>("/sql", { sort: sort.value, kind: kind.value, repeated: repeated.value ? "1" : "", q: q.value, limit: 200 })).queries;
    error.value = "";
  } catch (e) { error.value = (e as Error).message; }
}
load();
watch([sort, kind, repeated], load);
watch(q, () => { clearTimeout(t); t = setTimeout(load, 250); });
watch(() => filters.tick, load);
</script>

<template>
  <h1>SQL queries</h1>
  <div class="toolbar">
    <input v-model="q" placeholder="filter by SQL text…" style="width:280px" data-testid="sql-filter" />
    <label class="muted">Sort
      <select v-model="sort" data-testid="sql-sort">
        <option value="total_ns">total time</option><option value="calls">calls</option><option value="avg_ns">average time</option>
        <option value="max_ns">slowest call</option><option value="repeated">N+1 requests</option><option value="errors">errors</option><option value="requests">requests</option>
      </select>
    </label>
    <label class="muted">Kind
      <select v-model="kind"><option value="">all</option><option value="exec">exec</option><option value="query">query</option><option value="prepare">prepare</option><option value="execute">execute</option></select>
    </label>
    <label class="muted"><input type="checkbox" v-model="repeated" data-testid="sql-n1" /> only N+1 suspects</label>
  </div>
  <p v-if="error" class="err">{{ error }}</p>
  <div class="panel"><SqlTable :rows="rows" /></div>
  <p class="muted" style="margin-top:10px">PDO only. Parameters are never captured: statements show their placeholders. “N+1” counts requests that ran the same statement repeatedly, as flagged by the extension.</p>
</template>
