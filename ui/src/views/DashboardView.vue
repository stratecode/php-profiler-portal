<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { filters, get, type FnRow, type IoTarget, type Overview, type RequestRow, type RouteRow, type SqlQuery } from "../api";
import { fmtBytes, fmtInt, fmtNs, fmtPct } from "../format";
import KpiCard from "../components/KpiCard.vue";
import LineChart from "../components/LineChart.vue";
import FnTable from "../components/FnTable.vue";
import RequestsTable from "../components/RequestsTable.vue";
import TimeBreakdown from "../components/TimeBreakdown.vue";
import RouteBreakdown from "../components/RouteBreakdown.vue";
import SqlTable from "../components/SqlTable.vue";
import IoTable from "../components/IoTable.vue";
import RoutesTable from "../components/RoutesTable.vue";

const ov = ref<Overview>();
const fns = ref<FnRow[]>([]);
const slow = ref<RequestRow[]>([]);
const routes = ref<RouteRow[]>([]);
const hungry = ref<RequestRow[]>([]);
const topSql = ref<SqlQuery[]>([]);
const topHttp = ref<IoTarget[]>([]);
const error = ref("");

async function load() {
  try {
    [ov.value, fns.value, slow.value, routes.value, hungry.value] = await Promise.all([
      get<Overview>("/overview"),
      get<{ functions: FnRow[] }>("/functions", { sort: "self_ns", limit: 10 }).then((r) => r.functions),
      get<{ requests: RequestRow[] }>("/requests", { sort: "wall_ns", limit: 8 }).then((r) => r.requests),
      get<{ routes: RouteRow[] }>("/routes", { sort: "requests", limit: 8 }).then((r) => r.routes),
      get<{ requests: RequestRow[] }>("/requests", { sort: "mem", limit: 8 }).then((r) => r.requests),
    ]);
    topSql.value = (await get<{ queries: SqlQuery[] }>("/sql", { sort: "total_ns", limit: 6 })).queries;
    topHttp.value = (await get<{ targets: IoTarget[] }>("/io", { kind: "http", sort: "time_ns", limit: 6 })).targets;
    error.value = "";
  } catch (e) { error.value = (e as Error).message; }
}
load();
watch(() => filters.tick, load);

const k = computed(() => ov.value?.kpi);
const x = computed(() => ov.value?.series.map((s) => s.t) ?? []);
const totalSelf = computed(() => fns.value.length ? Math.max(...fns.value.map((f) => f.incl_ns)) : 1);
const lossPct = computed(() => (k.value && k.value.datagrams_expected ? k.value.datagrams_lost / k.value.datagrams_expected : 0));
</script>

<template>
  <h1>Dashboard</h1>
  <p v-if="error" class="err">{{ error }}</p>
  <div class="grid kpis" v-if="k">
    <KpiCard label="Requests" :value="fmtInt(k.requests)" :hint="`${fmtInt(k.stacks)} distinct call paths`" />
    <KpiCard label="p50" :value="fmtNs(k.p50_ns)" />
    <KpiCard label="p95" :value="fmtNs(k.p95_ns)" />
    <KpiCard label="p99" :value="fmtNs(k.p99_ns)" :hint="`max ${fmtNs(k.max_ns)}`" />
    <KpiCard v-if="k.http_requests" label="Server errors" :value="fmtInt(k.errors_5xx)" :tone="k.errors_5xx ? 'bad' : 'good'"
      :hint="`${fmtPct(k.errors_5xx / k.http_requests)} of ${fmtInt(k.http_requests)} HTTP requests · ${fmtInt(k.errors_4xx)} 4xx`" />
    <KpiCard v-if="k.mem_requests" label="Memory p95" :value="fmtBytes(k.mem_p95_bytes)"
      :tone="k.mem_max_ratio >= 0.9 ? 'bad' : k.mem_max_ratio >= 0.7 ? 'warn' : undefined"
      :hint="`max ${fmtBytes(k.mem_max_bytes)}${k.mem_max_ratio ? ' · ' + fmtPct(k.mem_max_ratio) + ' of limit' : ''}`" />
    <KpiCard v-if="k.mem_requests" label="Out of memory" :value="fmtInt(k.ooms)" :tone="k.ooms ? 'bad' : 'good'"
      :hint="`${fmtInt(k.fatals)} fatal error${k.fatals === 1 ? '' : 's'} in ${fmtInt(k.mem_requests)} requests with memory data`" />
    <KpiCard v-if="k.sql_calls" label="SQL queries" :value="fmtInt(k.sql_calls)" :hint="`${fmtNs(k.sql_time_ns)} in ${fmtInt(k.sql_requests)} requests`" />
    <KpiCard v-if="k.sql_calls" label="N+1 suspects" :value="fmtInt(k.n1_requests)" :tone="k.n1_requests ? 'warn' : 'good'" hint="requests repeating the same statement" />
    <KpiCard v-if="k.io_calls" label="File / HTTP I/O" :value="fmtInt(k.io_calls)" :tone="k.io_errors ? 'warn' : undefined" :hint="`${fmtNs(k.io_time_ns)} · ${fmtInt(k.io_errors)} failed`" />
    <KpiCard label="Datagram loss" :value="fmtPct(lossPct)" :tone="lossPct === 0 ? 'good' : lossPct < 0.02 ? 'warn' : 'bad'"
      :hint="`${fmtInt(k.datagrams_received)} of ${fmtInt(k.datagrams_expected)} received`" />
  </div>
  <div class="grid cols2" style="margin-top:14px" v-if="ov">
    <div class="panel"><h2>Throughput (requests / {{ ov.step }}s)</h2>
      <LineChart bars :x="x" :format="fmtInt" :series="[{ label: 'requests', color: 'var(--accent)', values: ov.series.map((s) => s.requests) }]" />
    </div>
    <div class="panel"><h2>Latency</h2>
      <LineChart :x="x" :format="fmtNs" :series="[
        { label: 'p50', color: '#4cc38a', values: ov.series.map((s) => s.p50_ns) },
        { label: 'p95', color: '#f0b429', values: ov.series.map((s) => s.p95_ns) },
        { label: 'p99', color: '#ef5b5b', values: ov.series.map((s) => s.p99_ns) }]" />
    </div>
  </div>
  <div class="grid cols2" style="margin-top:14px" v-if="ov && k?.mem_requests">
    <div class="panel"><h2>Memory per request (p95 peak, real)</h2>
      <LineChart :x="x" :format="fmtBytes" :series="[
        { label: 'p95 peak', color: '#b48ead', values: ov.series.map((s) => s.mem_p95_bytes) }]" />
    </div>
    <div class="panel" data-testid="hungry"><h2>Most memory-hungry requests · <RouterLink to="/requests">all</RouterLink></h2>
      <RequestsTable :rows="hungry" compact />
    </div>
  </div>
  <div class="grid cols2" style="margin-top:14px">
    <div class="panel"><h2>Where does the time go</h2><TimeBreakdown /></div>
    <div class="panel"><h2>Time per HTTP call · <RouterLink to="/routes">all</RouterLink></h2><RouteBreakdown /></div>
  </div>
  <div class="panel" style="margin-top:14px" v-if="routes.length"><h2>Most used HTTP calls · <RouterLink to="/routes">all</RouterLink></h2>
    <RoutesTable :rows="routes" />
  </div>
  <div class="grid cols2" style="margin-top:14px" v-if="topSql.length || topHttp.length">
    <div class="panel" data-testid="top-sql"><h2>Heaviest SQL · <RouterLink to="/queries">all</RouterLink></h2>
      <SqlTable :rows="topSql" compact />
    </div>
    <div class="panel" data-testid="top-http"><h2>External HTTP · <RouterLink to="/io">all</RouterLink></h2>
      <IoTable :rows="topHttp" />
    </div>
  </div>
  <div class="grid cols2" style="margin-top:14px">
    <div class="panel"><h2>Hottest functions (self time) · <RouterLink to="/functions">all</RouterLink></h2>
      <FnTable :rows="fns" :total="totalSelf" />
    </div>
    <div class="panel"><h2>Slowest requests · <RouterLink to="/requests">all</RouterLink></h2>
      <RequestsTable :rows="slow" />
    </div>
  </div>
</template>
