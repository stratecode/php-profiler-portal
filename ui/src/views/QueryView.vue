<script setup lang="ts">
import { ref } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { get, type SqlCaller } from "../api";
import { fmtDateTime, fmtInt, fmtNs } from "../format";
import StatusChip from "../components/StatusChip.vue";
import SqlBlock from "../components/SqlBlock.vue";

interface Detail {
  summary: { calls: number; total_ns: number; max_ns: number; errors: number; requests: number; repeated_requests: number; max_calls_per_request: number };
  callers: SqlCaller[];
  requests: { rid: string; ts: string; calls: number; total_ns: number; max_ns: number; repeated: number; http_method?: string; http_path?: string; http_status?: number }[];
}
const route = useRoute();
const sql = String(route.query.sql ?? "");
const kind = String(route.query.kind ?? "");
const d = ref<Detail>();
const error = ref("");
get<Detail>("/sql/detail", { sql, kind }).then((r) => (d.value = r)).catch((e) => (error.value = e.message));
</script>

<template>
  <h1>SQL statement <span class="chip">{{ kind }}</span></h1>
  <SqlBlock :sql="sql" />
  <p v-if="error" class="err">{{ error }}</p>
  <template v-if="d">
    <div class="panel" style="margin:14px 0" data-testid="sql-summary">
      <b>{{ fmtInt(d.summary.calls) }}</b> calls in <b>{{ fmtInt(d.summary.requests) }}</b> requests · total <b>{{ fmtNs(d.summary.total_ns) }}</b> · slowest {{ fmtNs(d.summary.max_ns) }}
      · <span :class="{ err: d.summary.errors > 0 }">{{ fmtInt(d.summary.errors) }} errors</span>
      · <span :class="{ warn: d.summary.repeated_requests > 0 }">N+1 in {{ fmtInt(d.summary.repeated_requests) }} requests (max {{ fmtInt(d.summary.max_calls_per_request) }} runs in one)</span>
    </div>
    <div class="grid cols2">
      <div class="panel"><h2>Called from</h2>
        <table data-testid="sql-callers"><thead><tr><th>Function</th><th class="num">Line</th><th class="num">Calls</th></tr></thead><tbody>
          <tr v-for="c in d.callers" :key="c.function + c.line"><td class="mono wrap">{{ c.function }}</td><td class="num">{{ c.line }}</td><td class="num">{{ fmtInt(c.count) }}</td></tr>
          <tr v-if="!d.callers.length"><td colspan="3" class="empty">No caller information.</td></tr>
        </tbody></table>
      </div>
      <div class="panel"><h2>Slowest requests</h2>
        <table><thead><tr><th>Time</th><th>Call</th><th class="num">Runs</th><th class="num">Total</th></tr></thead><tbody>
          <tr v-for="r in d.requests" :key="r.rid">
            <td><RouterLink :to="{ name: 'request', params: { rid: r.rid } }">{{ fmtDateTime(r.ts) }}</RouterLink></td>
            <td class="mono wrap"><template v-if="r.http_method"><StatusChip :status="r.http_status" /> <span class="method">{{ r.http_method }}</span> {{ r.http_path }}</template><span v-else class="muted">cli</span></td>
            <td class="num" :class="{ warn: r.repeated }">{{ r.calls }}</td><td class="num">{{ fmtNs(r.total_ns) }}</td>
          </tr>
        </tbody></table>
      </div>
    </div>
  </template>
</template>
<style scoped>pre { padding: 12px; margin: 0; white-space: pre-wrap; } .warn { color: var(--warn); }</style>
