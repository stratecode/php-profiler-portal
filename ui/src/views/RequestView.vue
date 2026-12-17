<script setup lang="ts">
import { ref } from "vue";
import { get, type FlameNode, type FnRow, type RequestRow } from "../api";
import { fmtDateTime, fmtInt, fmtNs } from "../format";
import FlameGraph from "../components/FlameGraph.vue";
import FnTable from "../components/FnTable.vue";

const props = defineProps<{ rid: string }>();
interface Detail { request: RequestRow | null; datagrams_received: number; total_ns: number; flame: FlameNode; functions: FnRow[] }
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
    <div class="panel"><h2>Flame graph</h2><FlameGraph :root="d.flame" /></div>
    <div class="panel" style="margin-top:14px"><h2>Functions</h2><FnTable :rows="d.functions.slice(0, 50)" :total="d.total_ns" /></div>
  </template>
</template>
