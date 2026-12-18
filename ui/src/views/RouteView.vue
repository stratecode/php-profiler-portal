<script setup lang="ts">
import { computed, ref } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { get } from "../api";
import { fmtBytes, fmtDateTime, fmtInt, fmtNs, fmtPct } from "../format";
import KpiCard from "../components/KpiCard.vue";
import LineChart from "../components/LineChart.vue";
import TimeBreakdown from "../components/TimeBreakdown.vue";
import ScopedClassGraph from "../components/ScopedClassGraph.vue";
import StatusChip from "../components/StatusChip.vue";

interface Detail {
  summary: Record<string, number>; step: number;
  series: { t: number; requests: number; p50_ns: number; p95_ns: number; errors: number; client_errors: number; mem_p95_bytes: number }[];
  statuses: { status: number; requests: number; p95_ns: number }[];
  paths: { path: string; requests: number; avg_ns: number }[];
  query_keys: { key: string; requests: number }[];
  slowest: { rid: string; ts: string; wall_ns: number; status: number; path: string }[];
  errors: { rid: string; ts: string; wall_ns: number; status: number; path: string; error_type: string; error_oom: number; error_message: string }[];
}
const route = useRoute();
const method = computed(() => String(route.query.method ?? ""));
const key = computed(() => String(route.query.route ?? ""));
const d = ref<Detail>();
const error = ref("");
get<Detail>("/routes/detail", { method: method.value, route: key.value }).then((r) => (d.value = r)).catch((e) => (error.value = e.message));
const x = computed(() => d.value?.series.map((s) => s.t) ?? []);
const s = computed(() => d.value?.summary ?? {});
</script>

<template>
  <h1 class="mono"><span class="method">{{ method }}</span> {{ key }}</h1>
  <p v-if="error" class="err">{{ error }}</p>
  <template v-if="d">
    <div class="grid kpis">
      <KpiCard label="Requests" :value="fmtInt(s.requests ?? 0)" />
      <KpiCard label="p50" :value="fmtNs(s.p50_ns ?? 0)" />
      <KpiCard label="p95" :value="fmtNs(s.p95_ns ?? 0)" :hint="`p99 ${fmtNs(s.p99_ns ?? 0)}`" />
      <KpiCard label="Total time" :value="fmtNs(s.total_ns ?? 0)" />
      <KpiCard label="5xx" :value="fmtInt(s.errors_5xx ?? 0)" :tone="s.errors_5xx ? 'bad' : 'good'" :hint="fmtPct((s.errors_5xx ?? 0) / Math.max(1, s.requests ?? 1)) + ' of requests'" />
      <KpiCard label="4xx" :value="fmtInt(s.errors_4xx ?? 0)" :tone="s.errors_4xx ? 'warn' : 'good'" />
      <KpiCard v-if="s.mem_requests" label="Memory p95" :value="fmtBytes(s.mem_p95_bytes ?? 0)"
        :tone="(s.mem_max_ratio ?? 0) >= 0.9 ? 'bad' : (s.mem_max_ratio ?? 0) >= 0.7 ? 'warn' : undefined"
        :hint="`max ${fmtBytes(s.mem_max_bytes ?? 0)}${s.mem_max_ratio ? ' · ' + fmtPct(s.mem_max_ratio) + ' of limit' : ''}`" />
      <KpiCard v-if="s.mem_requests" label="Out of memory" :value="fmtInt(s.ooms ?? 0)" :tone="s.ooms ? 'bad' : 'good'" />
    </div>
    <div class="panel" style="margin-top:14px" data-testid="route-breakdown-panel"><h2>Where the time goes</h2>
      <TimeBreakdown :scope="{ route: key, method }" />
    </div>
    <div class="panel" style="margin-top:14px"><h2>Classes involved</h2><ScopedClassGraph :scope="{ route: key, method }" /></div>
    <div class="grid cols2" style="margin-top:14px">
      <div class="panel"><h2>Calls over time (per {{ d.step }}s)</h2>
        <LineChart bars :x="x" :format="fmtInt" :series="[
          { label: 'requests', color: 'var(--accent)', values: d.series.map((p) => p.requests) },
          { label: '5xx', color: '#ef5b5b', values: d.series.map((p) => p.errors) }]" />
      </div>
      <div class="panel"><h2>Latency over time</h2>
        <LineChart :x="x" :format="fmtNs" :series="[
          { label: 'p50', color: '#4cc38a', values: d.series.map((p) => p.p50_ns) },
          { label: 'p95', color: '#f0b429', values: d.series.map((p) => p.p95_ns) }]" />
      </div>
    </div>
    <div class="panel" style="margin-top:14px" v-if="s.mem_requests"><h2>Memory over time (p95 peak, real)</h2>
      <LineChart :x="x" :format="fmtBytes" :series="[{ label: 'p95 peak', color: '#b48ead', values: d.series.map((p) => p.mem_p95_bytes) }]" />
    </div>
    <div class="grid cols2" style="margin-top:14px">
      <div class="panel"><h2>Status codes</h2>
        <table data-testid="status-table"><thead><tr><th>Status</th><th class="num">Requests</th><th class="num">p95</th></tr></thead><tbody>
          <tr v-for="r in d.statuses" :key="r.status"><td><StatusChip :status="r.status" /></td><td class="num">{{ fmtInt(r.requests) }}</td><td class="num">{{ fmtNs(r.p95_ns) }}</td></tr>
        </tbody></table>
      </div>
      <div class="panel"><h2>Concrete paths</h2>
        <table><thead><tr><th>Path</th><th class="num">Requests</th><th class="num">Avg</th></tr></thead><tbody>
          <tr v-for="r in d.paths" :key="r.path"><td class="mono wrap">{{ r.path }}</td><td class="num">{{ fmtInt(r.requests) }}</td><td class="num">{{ fmtNs(r.avg_ns) }}</td></tr>
        </tbody></table>
        <template v-if="d.query_keys.length"><h2 style="margin-top:14px">Query parameters seen</h2>
          <span v-for="k in d.query_keys" :key="k.key" class="chip mono" style="margin:0 6px 6px 0">{{ k.key }} · {{ fmtInt(k.requests) }}</span>
        </template>
      </div>
    </div>
    <div class="grid cols2" style="margin-top:14px">
      <div class="panel"><h2>Slowest</h2>
        <table><tbody><tr v-for="r in d.slowest" :key="r.rid"><td><RouterLink :to="{ name: 'request', params: { rid: r.rid } }">{{ fmtDateTime(r.ts) }}</RouterLink></td><td><StatusChip :status="r.status" /></td><td class="mono wrap">{{ r.path }}</td><td class="num">{{ fmtNs(r.wall_ns) }}</td></tr></tbody></table>
      </div>
      <div class="panel"><h2>Latest 5xx</h2>
        <table data-testid="route-errors"><tbody>
          <tr v-for="r in d.errors" :key="r.rid"><td><RouterLink :to="{ name: 'request', params: { rid: r.rid } }">{{ fmtDateTime(r.ts) }}</RouterLink></td><td><StatusChip :status="r.status" /> <span v-if="r.error_oom" class="chip server">OOM</span><span v-else-if="r.error_type" class="chip server" :title="r.error_message">fatal</span></td><td class="mono wrap">{{ r.path }}</td><td class="num">{{ fmtNs(r.wall_ns) }}</td></tr>
          <tr v-if="!d.errors.length"><td class="empty">No server errors in this range.</td></tr>
        </tbody></table>
      </div>
    </div>
  </template>
</template>
