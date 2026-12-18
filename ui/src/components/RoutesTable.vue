<script setup lang="ts">
import { RouterLink } from "vue-router";
import type { RouteRow } from "../api";
import { fmtBytes, fmtInt, fmtNs, fmtPct } from "../format";

defineProps<{ rows: RouteRow[] }>();
</script>
<template>
  <table data-testid="routes-table">
    <thead><tr><th>Call</th><th class="num">Requests</th><th class="num">p50</th><th class="num">p95</th><th class="num">p99</th><th class="num">5xx</th><th class="num">4xx</th><th class="num">Mem p95</th><th class="num">OOM</th><th class="num" title="Average SQL statements per request (max)">SQL / req</th><th class="num">Avg size</th></tr></thead>
    <tbody>
      <tr v-for="r in rows" :key="r.method + r.route">
        <td class="mono wrap">
          <RouterLink :to="{ name: 'route', query: { method: r.method, route: r.route } }"><span class="method">{{ r.method }}</span> {{ r.route }}</RouterLink>
          <span v-if="!r.from_template" class="muted" title="Grouped by normalising the path: the app did not report a route template"> ~</span>
        </td>
        <td class="num">{{ fmtInt(r.requests) }}</td>
        <td class="num">{{ fmtNs(r.p50_ns) }}</td><td class="num">{{ fmtNs(r.p95_ns) }}</td><td class="num">{{ fmtNs(r.p99_ns) }}</td>
        <td class="num" :class="{ err: r.errors_5xx > 0 }">{{ r.errors_5xx ? `${fmtInt(r.errors_5xx)} (${fmtPct(r.error_rate)})` : "0" }}</td>
        <td class="num">{{ fmtInt(r.errors_4xx) }}</td>
        <td class="num" :title="`max ${fmtBytes(r.mem_max_bytes)}`">{{ fmtBytes(r.mem_p95_bytes) }}</td>
        <td class="num" :class="{ err: r.ooms > 0 }">{{ r.ooms ? fmtInt(r.ooms) : "0" }}</td>
        <td class="num" :title="`max ${r.sql_max_calls ?? 0} in one request`">{{ r.sql_avg_calls ? Math.round(r.sql_avg_calls * 10) / 10 : "–" }}<span v-if="r.sql_max_calls > 20" class="chip server" style="margin-left:4px">N+1?</span></td>
        <td class="num muted">{{ r.avg_bytes ? Math.round(r.avg_bytes) + " B" : "–" }}</td>
      </tr>
      <tr v-if="!rows.length"><td colspan="11" class="empty">No HTTP requests in this range.</td></tr>
    </tbody>
  </table>
</template>
