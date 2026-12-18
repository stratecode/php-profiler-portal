<script setup lang="ts">
import { RouterLink } from "vue-router";
import type { FnRow } from "../api";
import Frame from "./Frame.vue";
import { fmtInt, fmtNs, fmtPct } from "../format";

const props = defineProps<{ rows: FnRow[]; total: number; showRequests?: boolean }>();
const pct = (v: number) => Math.min(100, (v / (props.total || 1)) * 100);
</script>
<template>
  <table data-testid="fn-table">
    <thead><tr><th>Function</th><th class="num">Self</th><th class="num">Self %</th><th /><th class="num">Inclusive</th><th class="num">Incl %</th><th v-if="showRequests" class="num">Requests</th></tr></thead>
    <tbody>
      <tr v-for="f in rows" :key="f.name">
        <td class="mono wrap"><RouterLink :to="{ name: 'function', query: { name: f.name } }"><Frame :name="f.name" /></RouterLink></td>
        <td class="num">{{ fmtNs(f.self_ns) }}</td>
        <td class="num">{{ fmtPct(f.self_ns / (total || 1)) }}</td>
        <td style="width:90px"><div class="bar"><i :style="{ width: pct(f.self_ns) + '%' }" /></div></td>
        <td class="num">{{ fmtNs(f.incl_ns) }}</td>
        <td class="num">{{ fmtPct(f.incl_ns / (total || 1)) }}</td>
        <td v-if="showRequests" class="num">{{ fmtInt(f.requests ?? 0) }}</td>
      </tr>
      <tr v-if="!rows.length"><td colspan="7" class="empty">No data in this range.</td></tr>
    </tbody>
  </table>
</template>
