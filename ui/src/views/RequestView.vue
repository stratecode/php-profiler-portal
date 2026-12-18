<script setup lang="ts">
import { ref } from "vue";
import { get, type FlameNode, type FnRow, type HttpMeta } from "../api";
import { fmtDateTime, fmtInt, fmtNs } from "../format";
import FlameGraph from "../components/FlameGraph.vue";
import FnTable from "../components/FnTable.vue";
import TimeBreakdown from "../components/TimeBreakdown.vue";
import ScopedClassGraph from "../components/ScopedClassGraph.vue";
import StatusChip from "../components/StatusChip.vue";
import { RouterLink } from "vue-router";

const props = defineProps<{ rid: string }>();
interface Detail { request: HttpMeta | null; datagrams_received: number; total_ns: number; flame: FlameNode; functions: FnRow[] }
const d = ref<Detail>();
const error = ref("");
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
    <div class="panel" style="margin-bottom:14px" data-testid="req-breakdown"><h2>Where the time went</h2>
      <TimeBreakdown :scope="{ rid }" />
    </div>
    <div class="panel" style="margin-bottom:14px"><h2>Classes involved</h2><ScopedClassGraph :scope="{ rid }" /></div>
    <div class="panel"><h2>Flame graph</h2><FlameGraph :root="d.flame" /></div>
    <div class="panel" style="margin-top:14px"><h2>Functions</h2><FnTable :rows="d.functions.slice(0, 50)" :total="d.total_ns" /></div>
  </template>
</template>
