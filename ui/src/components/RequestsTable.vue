<script setup lang="ts">
import { RouterLink } from "vue-router";
import type { RequestRow } from "../api";
import { fmtDateTime, fmtNs } from "../format";

defineProps<{ rows: RequestRow[]; showLoss?: boolean }>();
const lost = (r: RequestRow) => Math.max(0, r.datagrams - (r.datagrams_received ?? r.datagrams));
</script>
<template>
  <table data-testid="req-table">
    <thead><tr><th>Time</th><th>App</th><th>Host</th><th class="num">PID</th><th class="num">Req #</th><th class="num">Wall time</th><th v-if="showLoss" class="num">Datagrams</th></tr></thead>
    <tbody>
      <tr v-for="r in rows" :key="r.rid + r.ts">
        <td><RouterLink :to="{ name: 'request', params: { rid: r.rid } }">{{ fmtDateTime(r.ts) }}</RouterLink></td>
        <td>{{ r.app }}</td><td class="muted">{{ r.host }}</td><td class="num">{{ r.pid }}</td><td class="num">{{ r.req }}</td>
        <td class="num">{{ fmtNs(r.wall_ns) }}</td>
        <td v-if="showLoss" class="num" :class="{ err: lost(r) > 0 }">{{ r.datagrams_received ?? "?" }}/{{ r.datagrams }}</td>
      </tr>
      <tr v-if="!rows.length"><td colspan="7" class="empty">No requests in this range. Send some with php-profiler (see README).</td></tr>
    </tbody>
  </table>
</template>
