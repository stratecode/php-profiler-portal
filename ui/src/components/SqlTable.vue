<script setup lang="ts">
import { RouterLink } from "vue-router";
import type { SqlQuery } from "../api";
import { fmtInt, fmtNs } from "../format";

defineProps<{ rows: SqlQuery[]; compact?: boolean }>();
</script>
<template>
  <table data-testid="sql-table">
    <thead><tr><th>Statement</th><th class="num">Calls</th><th class="num">Total</th><th class="num">Avg</th><th v-if="!compact" class="num">Max</th><th v-if="!compact" class="num">Requests</th><th class="num" title="Requests that ran this statement repeatedly (N+1 suspect)">N+1</th><th v-if="!compact" class="num">Errors</th></tr></thead>
    <tbody>
      <tr v-for="r in rows" :key="r.kind + r.sql">
        <td class="mono wrap sqlcell"><span class="chip">{{ r.kind }}</span>
          <RouterLink :to="{ name: 'query', query: { sql: r.sql, kind: r.kind } }">{{ r.sql.length > 160 ? r.sql.slice(0, 160) + "…" : r.sql }}</RouterLink></td>
        <td class="num">{{ fmtInt(r.calls) }}</td>
        <td class="num">{{ fmtNs(r.total_ns) }}</td>
        <td class="num">{{ fmtNs(r.avg_ns) }}</td>
        <td v-if="!compact" class="num">{{ fmtNs(r.max_ns) }}</td>
        <td v-if="!compact" class="num">{{ fmtInt(r.requests) }}</td>
        <td class="num" :class="{ warn: r.repeated_requests > 0 }" :title="`up to ${r.max_calls_per_request} runs in one request`">{{ r.repeated_requests ? fmtInt(r.repeated_requests) : "–" }}</td>
        <td v-if="!compact" class="num" :class="{ err: r.errors > 0 }">{{ r.errors ? fmtInt(r.errors) : "0" }}</td>
      </tr>
      <tr v-if="!rows.length"><td colspan="8" class="empty">No SQL queries in this range.</td></tr>
    </tbody>
  </table>
</template>
<style scoped>.sqlcell .chip { margin-right: 6px; } .warn { color: var(--warn); }</style>
