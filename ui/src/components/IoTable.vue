<script setup lang="ts">
import type { IoTarget } from "../api";
import { fmtBytes, fmtInt, fmtNs } from "../format";

defineProps<{ rows: IoTarget[] }>();
</script>
<template>
  <table data-testid="io-table">
    <thead><tr><th>Target</th><th class="num">Calls</th><th class="num">Total</th><th class="num">Avg</th><th class="num">Errors</th><th class="num">Read</th><th class="num">Written</th><th class="num">Requests</th></tr></thead>
    <tbody>
      <tr v-for="r in rows" :key="r.kind + r.target">
        <td class="mono wrap">{{ r.target }}</td>
        <td class="num">{{ fmtInt(r.calls) }}</td>
        <td class="num">{{ fmtNs(r.time_ns) }}</td>
        <td class="num" :title="`worst ${fmtNs(r.worst_ns)}`">{{ fmtNs(r.avg_ns) }}</td>
        <td class="num" :class="{ err: r.errors > 0 }">{{ r.errors ? fmtInt(r.errors) : "0" }}</td>
        <td class="num">{{ fmtBytes(r.bytes_read) }}</td>
        <td class="num">{{ fmtBytes(r.bytes_written) }}</td>
        <td class="num">{{ fmtInt(r.requests) }}</td>
      </tr>
      <tr v-if="!rows.length"><td colspan="8" class="empty">Nothing in this range.</td></tr>
    </tbody>
  </table>
</template>
