<script setup lang="ts">
import { computed, ref } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { get } from "../api";
import { fmtDateTime, fmtInt, fmtNs, fmtPct } from "../format";
import Frame from "../components/Frame.vue";
import SqlBlock from "../components/SqlBlock.vue";

interface Detail {
  name: string; self_ns: number; incl_ns: number;
  callers: { name: string; ns: number }[]; callees: { name: string; ns: number }[];
  slowest_requests: { rid: string; app: string; ts: string; ns: number }[];
  statements?: { kind: string; sql: string; calls: number; total_ns: number; max_ns: number }[];
}
const route = useRoute();
const name = computed(() => String(route.query.name ?? ""));
const d = ref<Detail>();
const error = ref("");
get<Detail>("/functions/detail", { name: name.value }).then((r) => (d.value = r)).catch((e) => (error.value = e.message));
const max = (rows: { ns: number }[]) => Math.max(1, ...rows.map((r) => r.ns));
</script>

<template>
  <h1 data-testid="fn-title"><Frame :name="name" /></h1>
  <p v-if="error" class="err">{{ error }}</p>
  <template v-if="d">
    <div class="panel" style="margin-bottom:14px" data-testid="fn-summary">
      Self <b>{{ fmtNs(d.self_ns) }}</b> · Inclusive <b>{{ fmtNs(d.incl_ns) }}</b>
      <span class="muted"> ({{ fmtPct(d.incl_ns ? d.self_ns / d.incl_ns : 0) }} of inclusive time is spent in the function itself)</span>
    </div>
    <div v-if="d.statements?.length" class="panel" style="margin-bottom:14px" data-testid="fn-statements">
      <h2>Full statement{{ d.statements.length > 1 ? "s" : "" }}</h2>
      <p v-if="d.statements.length > 1" class="muted">The frame text is cut, so {{ d.statements.length }} statements share it.</p>
      <div v-for="s in d.statements" :key="s.kind + s.sql" style="margin-bottom:10px">
        <div class="muted" style="margin-bottom:4px"><span class="chip">{{ s.kind }}</span> {{ fmtInt(s.calls) }} calls · total {{ fmtNs(s.total_ns) }} · slowest {{ fmtNs(s.max_ns) }}
          · <RouterLink :to="{ name: 'query', query: { sql: s.sql, kind: s.kind } }">query details →</RouterLink></div>
        <SqlBlock :sql="s.sql" />
      </div>
    </div>
    <div class="grid cols2">
      <div class="panel"><h2>Called by</h2>
        <table><tbody>
          <tr v-for="c in d.callers" :key="c.name"><td class="mono wrap"><RouterLink :to="{ name: 'function', query: { name: c.name } }"><Frame :name="c.name" /></RouterLink></td>
            <td class="num">{{ fmtNs(c.ns) }}</td><td style="width:90px"><div class="bar"><i :style="{ width: (c.ns / max(d.callers)) * 100 + '%' }" /></div></td></tr>
        </tbody></table>
      </div>
      <div class="panel"><h2>Spends time in</h2>
        <table><tbody>
          <tr v-if="d.self_ns"><td class="muted">(itself)</td><td class="num">{{ fmtNs(d.self_ns) }}</td><td style="width:90px"><div class="bar"><i :style="{ width: (d.self_ns / Math.max(d.self_ns, max(d.callees))) * 100 + '%' }" /></div></td></tr>
          <tr v-for="c in d.callees" :key="c.name"><td class="mono wrap"><RouterLink :to="{ name: 'function', query: { name: c.name } }"><Frame :name="c.name" /></RouterLink></td>
            <td class="num">{{ fmtNs(c.ns) }}</td><td style="width:90px"><div class="bar"><i :style="{ width: (c.ns / Math.max(d.self_ns, max(d.callees))) * 100 + '%' }" /></div></td></tr>
          <tr v-if="!d.callees.length && !d.self_ns"><td class="empty">–</td></tr>
        </tbody></table>
      </div>
    </div>
    <div class="panel" style="margin-top:14px"><h2>Requests where it costs the most</h2>
      <table><tbody>
        <tr v-for="r in d.slowest_requests" :key="r.rid"><td><RouterLink :to="{ name: 'request', params: { rid: r.rid } }">{{ fmtDateTime(r.ts) }}</RouterLink></td><td>{{ r.app }}</td><td class="num">{{ fmtNs(r.ns) }}</td></tr>
      </tbody></table>
    </div>
  </template>
</template>
