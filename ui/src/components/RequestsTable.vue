<script setup lang="ts">
import { RouterLink } from "vue-router";
import type { RequestRow } from "../api";
import { fmtDateTime, fmtNs } from "../format";
import StatusChip from "./StatusChip.vue";
import MemChip from "./MemChip.vue";

defineProps<{ rows: RequestRow[]; showLoss?: boolean; compact?: boolean }>();
const lost = (r: RequestRow) => Math.max(0, r.datagrams - (r.datagrams_received ?? r.datagrams));
</script>
<template>
  <table data-testid="req-table">
    <thead><tr><th>Time</th><th v-if="!compact">App</th><th>Call</th><th>Status</th><th class="num">Peak memory</th><th class="num">SQL</th><th class="num">I/O</th><th v-if="!compact">Host</th><th v-if="!compact" class="num">PID</th><th v-if="!compact" class="num">Req #</th><th class="num">Wall time</th><th v-if="showLoss" class="num">Datagrams</th></tr></thead>
    <tbody>
      <tr v-for="r in rows" :key="r.rid + r.ts">
        <td><RouterLink :to="{ name: 'request', params: { rid: r.rid } }">{{ fmtDateTime(r.ts) }}</RouterLink></td>
        <td v-if="!compact">{{ r.app }}</td>
        <td class="wrap mono"><template v-if="r.http_method"><span class="method">{{ r.http_method }}</span> {{ r.http_route_key || r.http_path }}
          <div v-if="r.http_path && r.http_path !== r.http_route_key" class="muted real-url" data-testid="real-url" :title="'URL path as received (query string not included)'">{{ r.http_path }}</div></template><span v-else class="muted">cli</span></td>
        <td><StatusChip :status="r.http_status" /> <span v-if="r.error_oom" class="chip server" title="Allowed memory size exhausted" data-testid="oom-chip">OOM</span><span v-else-if="r.error_type" class="chip server" :title="r.error_type">fatal</span></td>
        <td class="num"><MemChip :peak="r.mem_peak_real_bytes" :limit="r.mem_limit_bytes" /></td>
        <td class="num" data-testid="sql-cell"><span v-if="r.sql_calls" :title="fmtNs(r.sql_time_ns ?? 0) + ' in queries'">{{ r.sql_calls }} <span class="muted">· {{ fmtNs(r.sql_time_ns ?? 0) }}</span></span><span v-else class="muted">–</span></td>
        <td class="num" data-testid="io-cell"><span v-if="r.io_calls" :title="fmtNs(r.io_time_ns ?? 0) + ' in file/HTTP operations'">{{ r.io_calls }} <span class="muted">· {{ fmtNs(r.io_time_ns ?? 0) }}</span></span><span v-else class="muted">–</span></td>
        <td v-if="!compact" class="muted">{{ r.host }}</td><td v-if="!compact" class="num">{{ r.pid }}</td><td v-if="!compact" class="num">{{ r.req }}</td>
        <td class="num">{{ fmtNs(r.wall_ns) }}</td>
        <td v-if="showLoss" class="num" :class="{ err: lost(r) > 0 }">{{ r.datagrams_received ?? "?" }}/{{ r.datagrams }}</td>
      </tr>
      <tr v-if="!rows.length"><td colspan="12" class="empty">No requests in this range. Send some with php-profiler (see README).</td></tr>
    </tbody>
  </table>
</template>

<style scoped>
.real-url { font-size: 11.5px; margin-top: 1px; word-break: break-all; }
</style>
