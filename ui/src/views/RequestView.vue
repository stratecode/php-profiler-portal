<script setup lang="ts">
import { ref } from "vue";
import { get, type FlameNode, type FnRow, type HttpMeta, type RequestIo, type RequestQuery } from "../api";
import { fmtBytes, fmtDateTime, fmtInt, fmtNs, fmtPct } from "../format";
import FlameGraph from "../components/FlameGraph.vue";
import FnTable from "../components/FnTable.vue";
import TimeBreakdown from "../components/TimeBreakdown.vue";
import Timeline from "../components/Timeline.vue";
import ScopedClassGraph from "../components/ScopedClassGraph.vue";
import StatusChip from "../components/StatusChip.vue";
import { RouterLink } from "vue-router";

const props = defineProps<{ rid: string }>();
interface Detail { request: HttpMeta | null; datagrams_received: number; total_ns: number; flame: FlameNode; functions: FnRow[]; queries: RequestQuery[]; io: RequestIo[] }
const d = ref<Detail>();
const error = ref("");
const callers = (q: RequestQuery): { function: string; line: number; count: number }[] => { try { return JSON.parse(q.callers); } catch { return []; } };
const fns = (d: Detail) => d.io.filter((o) => o.entry === "function");
const paths = (d: Detail) => d.io.filter((o) => o.entry === "path");
get<Detail>("/requests/detail", { rid: props.rid }, false).then((r) => (d.value = r)).catch((e) => (error.value = e.message));
</script>

<template>
  <h1>Request <span class="mono muted">{{ rid }}</span></h1>
  <p v-if="error" class="err">{{ error }}</p>
  <template v-if="d">
    <div class="panel" style="margin-bottom:14px" data-testid="req-meta">
      <template v-if="d.request">
        <b>{{ d.request.app }}</b> on {{ d.request.host }} (pid {{ d.request.pid }}) · {{ fmtDateTime(d.request.ts) }} ·
        wall <b>{{ fmtNs(d.request.wall_ns) }}</b> ·
        datagrams <span :class="{ err: d.datagrams_received < d.request.datagrams }">{{ d.datagrams_received }}/{{ d.request.datagrams }}</span>
      </template>
      <template v-else><span class="err">Request summary not received</span> — stacks only ({{ fmtNs(d.total_ns) }})</template>
      · measured {{ fmtNs(d.total_ns) }} in {{ fmtInt(d.functions.length) }} functions
    </div>
    <div class="panel" style="margin-bottom:14px" v-if="d.request?.error_type" data-testid="fatal-meta">
      <h2>Fatal error</h2>
      <div><span class="chip server">{{ d.request.error_oom ? "Out of memory" : d.request.error_type }}</span>
        <span class="mono muted">&nbsp;{{ d.request.error_file }}:{{ d.request.error_line }}</span></div>
      <pre class="mono wrap" style="margin:8px 0 0">{{ d.request.error_message }}</pre>
    </div>
    <div class="panel" style="margin-bottom:14px" v-if="d.request?.mem_peak_real_bytes" data-testid="mem-meta">
      <h2>Memory</h2>
      <div class="memrow">
        <div class="bar" v-if="d.request.mem_limit_bytes > 0" style="width:260px;height:10px">
          <i :style="{ width: Math.min(100, (d.request.mem_peak_real_bytes / d.request.mem_limit_bytes) * 100) + '%', background: d.request.mem_peak_real_bytes / d.request.mem_limit_bytes >= 0.9 ? 'var(--bad)' : 'var(--accent)' }" />
        </div>
        <span>peak (real) <b>{{ fmtBytes(d.request.mem_peak_real_bytes) }}</b>
          <template v-if="d.request.mem_limit_bytes > 0"> of {{ fmtBytes(d.request.mem_limit_bytes) }} ({{ fmtPct(d.request.mem_peak_real_bytes / d.request.mem_limit_bytes) }})</template>
          <template v-else-if="d.request.mem_limit_bytes === -1"> · memory_limit unlimited</template></span>
        <span class="muted">peak used {{ fmtBytes(d.request.mem_peak_bytes) }} · at end {{ fmtBytes(d.request.mem_usage_bytes) }}<template v-if="d.request.mem_rss_bytes"> · RSS {{ fmtBytes(d.request.mem_rss_bytes) }}</template></span>
      </div>
    </div>
    <div class="panel" style="margin-bottom:14px" v-if="d.request?.http_method" data-testid="http-meta">
      <h2>HTTP</h2>
      <div class="mono"><StatusChip :status="d.request.http_status" /> <span class="method">{{ d.request.http_method }}</span> {{ d.request.http_path }}
        <span v-if="d.request.http_host" class="muted"> · {{ d.request.http_host }}</span>
        <span v-if="d.request.http_bytes" class="muted"> · {{ d.request.http_bytes }} B</span></div>
      <div style="margin-top:6px">Route:
        <RouterLink :to="{ name: 'route', query: { method: d.request.http_method, route: d.request.http_route_key } }" class="mono">{{ d.request.http_route_key }}</RouterLink>
        <span v-if="!d.request.http_route" class="muted"> (no template from the app: grouped by normalised path)</span>
      </div>
      <div v-if="d.request.http_query" style="margin-top:6px">Query: <span class="mono">{{ d.request.http_query }}</span></div>
      <div v-else-if="d.request.http_query_keys.length" style="margin-top:6px">Query parameters: <span v-for="k in d.request.http_query_keys" :key="k" class="chip mono" style="margin-right:6px">{{ k }}</span></div>
      <table v-if="Object.keys(d.request.http_headers).length" style="margin-top:8px"><tbody>
        <tr v-for="(v, k) in d.request.http_headers" :key="k"><td class="mono muted">{{ k }}</td><td class="mono wrap">{{ v }}</td></tr>
      </tbody></table>
    </div>
    <div class="panel" style="margin-bottom:14px" v-if="d.queries.length" data-testid="req-sql">
      <h2>SQL · {{ fmtInt(d.request?.sql_calls ?? d.queries.reduce((a, q) => a + q.calls, 0)) }} statements · {{ fmtNs(d.request?.sql_time_ns ?? 0) }}</h2>
      <table><thead><tr><th>Statement</th><th class="num">Runs</th><th class="num">Total</th><th class="num">Max</th><th class="num">Rows</th><th class="num">Errors</th><th>Called from</th></tr></thead><tbody>
        <tr v-for="q in d.queries" :key="q.kind + q.sql">
          <td class="mono wrap"><span class="chip">{{ q.kind }}</span> <span v-if="q.repeated" class="chip server" title="same statement repeated: N+1 suspect" data-testid="n1-chip">N+1</span>
            <RouterLink :to="{ name: 'query', query: { sql: q.sql, kind: q.kind } }">{{ q.sql.length > 200 ? q.sql.slice(0, 200) + "…" : q.sql }}</RouterLink></td>
          <td class="num">{{ q.calls }}</td><td class="num">{{ fmtNs(q.total_ns) }}</td><td class="num">{{ fmtNs(q.max_ns) }}</td>
          <td class="num">{{ q.rows >= 0 ? q.rows : "–" }}</td><td class="num" :class="{ err: q.errors > 0 }">{{ q.errors }}</td>
          <td class="mono wrap muted"><div v-for="c in callers(q).slice(0, 3)" :key="c.function + c.line">{{ c.function }}:{{ c.line }} ×{{ c.count }}</div></td>
        </tr>
      </tbody></table>
    </div>
    <div class="panel" style="margin-bottom:14px" v-if="d.io.length" data-testid="req-io">
      <h2>File and HTTP I/O · {{ fmtInt(d.request?.io_calls ?? 0) }} operations · {{ fmtNs(d.request?.io_time_ns ?? 0) }}
        <span v-if="d.request?.io_errors" class="chip server">{{ d.request.io_errors }} failed</span>
        <span class="muted" v-if="d.request?.io_bytes_read || d.request?.io_bytes_written"> · {{ fmtBytes(d.request.io_bytes_read) }} read / {{ fmtBytes(d.request.io_bytes_written) }} written</span></h2>
      <table><thead><tr><th>Function</th><th class="num">Calls</th><th class="num">Time</th><th class="num">Errors</th><th class="num">Read</th><th class="num">Written</th></tr></thead><tbody>
        <tr v-for="o in fns(d)" :key="o.fn"><td class="mono">{{ o.fn }}</td><td class="num">{{ o.calls }}</td><td class="num">{{ fmtNs(o.time_ns) }}</td><td class="num" :class="{ err: o.errors > 0 }">{{ o.errors }}</td><td class="num">{{ fmtBytes(o.bytes_read) }}</td><td class="num">{{ fmtBytes(o.bytes_written) }}</td></tr>
      </tbody></table>
      <h3 style="margin:12px 0 4px" v-if="paths(d).length">Slowest targets</h3>
      <table v-if="paths(d).length" data-testid="req-io-paths"><thead><tr><th>Target</th><th class="num">Calls</th><th class="num">Time</th><th class="num">Errors</th><th class="num">Read</th><th class="num">Written</th></tr></thead><tbody>
        <tr v-for="o in paths(d)" :key="o.path"><td class="mono wrap">{{ o.path }}</td><td class="num">{{ o.calls }}</td><td class="num">{{ fmtNs(o.time_ns) }}</td><td class="num" :class="{ err: o.errors > 0 }">{{ o.errors }}</td><td class="num">{{ fmtBytes(o.bytes_read) }}</td><td class="num">{{ fmtBytes(o.bytes_written) }}</td></tr>
      </tbody></table>
    </div>
    <div class="panel" style="margin-bottom:14px" data-testid="req-timeline"><h2>Timeline</h2><Timeline :rid="rid" /></div>
    <div class="panel" style="margin-bottom:14px" data-testid="req-breakdown"><h2>Where the time went</h2>
      <TimeBreakdown :scope="{ rid }" />
    </div>
    <div class="panel" style="margin-bottom:14px"><h2>Classes involved</h2><ScopedClassGraph :scope="{ rid }" /></div>
    <div class="panel"><h2>Flame graph</h2><FlameGraph :root="d.flame" /></div>
    <div class="panel" style="margin-top:14px"><h2>Functions</h2><FnTable :rows="d.functions.slice(0, 50)" :total="d.total_ns" /></div>
  </template>
</template>

<style scoped>
.memrow { display: flex; gap: 18px; align-items: center; flex-wrap: wrap; }
</style>
