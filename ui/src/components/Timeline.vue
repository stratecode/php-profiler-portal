<script setup lang="ts">
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import { get } from "../api";
import { CAT_COLOR } from "../categories";
import { fmtNs } from "../format";
import Frame from "./Frame.vue";

/**
 * The request's calls in execution order: a flame chart (x = time, rows = call depth) on top and, below,
 * the same calls as an indented list in the order they ran, with a bar per call (a waterfall).
 */
interface Call { start_ns: number; dur_ns: number; depth: number; fn: string; line: number; cat: string }
interface Row extends Call { i: number; parent: number; self_ns: number; kids: number }
const props = defineProps<{ rid: string }>();
const data = ref<{ expected: number; truncated: boolean; calls: Call[] }>();
const error = ref("");
get<{ expected: number; truncated: boolean; calls: Call[] }>("/requests/timeline", { rid: props.rid }, false)
  .then((r) => (data.value = r)).catch((e) => (error.value = e.message));

/** Parent, self time and child count for each call; calls are sorted by start then depth, so a stack suffices. */
const rows = computed<Row[]>(() => {
  const out: Row[] = [];
  const stack: number[] = [];
  for (const [i, c] of (data.value?.calls ?? []).entries()) {
    while (stack.length && out[stack[stack.length - 1]!]!.depth >= c.depth) stack.pop();
    const parent = stack.length ? stack[stack.length - 1]! : -1;
    out.push({ ...c, i, parent, self_ns: c.dur_ns, kids: 0 });
    if (parent >= 0) { out[parent]!.self_ns -= c.dur_ns; out[parent]!.kids++; }
    stack.push(i);
  }
  for (const r of out) r.self_ns = Math.max(0, r.self_ns);
  return out;
});
const total = computed(() => Math.max(1, ...rows.value.map((r) => r.start_ns + r.dur_ns)));
const maxDepth = computed(() => Math.max(0, ...rows.value.map((r) => r.depth)));

// Zoom window in ns.
const win = ref<[number, number] | null>(null);
const w0 = computed(() => win.value?.[0] ?? 0);
const w1 = computed(() => win.value?.[1] ?? total.value);
const span = computed(() => Math.max(1, w1.value - w0.value));
const W = 1200, ROW = 18;
const x = (ns: number) => ((ns - w0.value) / span.value) * W;
const visible = computed(() => rows.value.filter((r) => r.start_ns + r.dur_ns > w0.value && r.start_ns < w1.value));
const hovered = ref<Row | null>(null);
const selected = ref(-1);

let dragFrom: number | null = null;
const drag = ref<[number, number] | null>(null);
const toNs = (ev: MouseEvent) => {
  const r = (ev.currentTarget as SVGElement).getBoundingClientRect();
  return w0.value + ((ev.clientX - r.left) / r.width) * span.value;
};
function down(ev: MouseEvent) { dragFrom = toNs(ev); drag.value = null; }
function move(ev: MouseEvent) { if (dragFrom !== null) drag.value = [Math.min(dragFrom, toNs(ev)), Math.max(dragFrom, toNs(ev))]; }
function up() {
  if (drag.value && drag.value[1] - drag.value[0] > total.value / 500) win.value = drag.value;
  dragFrom = null; drag.value = null;
}
const reset = () => (win.value = null);
function focusOn(r: Row) { selected.value = r.i; win.value = [r.start_ns, r.start_ns + Math.max(1, r.dur_ns)]; }

// Collapsible list.
const collapsed = ref(new Set<number>());
const hidden = (r: Row) => { for (let p = r.parent; p >= 0; p = rows.value[p]!.parent) if (collapsed.value.has(p)) return true; return false; };
function toggle(r: Row) { collapsed.value.has(r.i) ? collapsed.value.delete(r.i) : collapsed.value.add(r.i); collapsed.value = new Set(collapsed.value); }
const LIMIT = 800;
const all = ref(false);
const listed = computed(() => visible.value.filter((r) => !hidden(r)));
const shown = computed(() => (all.value ? listed.value : listed.value.slice(0, LIMIT)));
const barLeft = (r: Row) => Math.max(0, ((r.start_ns - w0.value) / span.value) * 100);
const barWidth = (r: Row) => Math.max(0.3, Math.min(100 - barLeft(r), (r.dur_ns / span.value) * 100));
</script>

<template>
  <div data-testid="timeline">
    <p v-if="error" class="err">{{ error }}</p>
    <p v-else-if="data && !rows.length" class="empty" data-testid="timeline-empty">
      No ordered calls for this request. Enable them in the extension with <code>php_profiler.timeline=on</code> (see the extension's INGEST docs)
      and run the request again.
    </p>
    <template v-else-if="data">
      <p class="muted">
        {{ rows.length }} calls of at least the extension's minimum duration, in execution order. Drag on the chart to zoom, click a call to zoom into it.
        <span v-if="data.truncated" class="warn" data-testid="timeline-truncated"> The extension kept only the longest {{ rows.length }} of {{ data.expected }} calls.</span>
        <span v-else-if="data.expected && data.expected !== rows.length" class="warn"> {{ rows.length }} of {{ data.expected }} calls received (some datagrams were lost).</span>
      </p>
      <div class="bar2">
        <button type="button" :disabled="!win" data-testid="tl-reset" @click="reset">Reset zoom</button>
        <span class="mono muted">{{ fmtNs(w0) }} – {{ fmtNs(w1) }} of {{ fmtNs(total) }}</span>
        <span class="legend"><i v-for="(c, k) in CAT_COLOR" :key="k" :style="{ background: c }" />{{ Object.keys(CAT_COLOR).join(" · ") }}</span>
      </div>
      <svg :viewBox="`0 0 ${W} ${(maxDepth + 1) * ROW}`" width="100%" :height="(maxDepth + 1) * ROW * 0.9" preserveAspectRatio="none"
        class="chart" data-testid="tl-chart" @mousedown="down" @mousemove="move" @mouseup="up" @mouseleave="up">
        <g v-for="r in visible" :key="r.i" data-testid="tl-call" @mouseenter="hovered = r" @click.stop="focusOn(r)">
          <rect :x="Math.max(0, x(r.start_ns))" :y="r.depth * ROW" :width="Math.max(0.8, Math.min(W, x(r.start_ns + r.dur_ns)) - Math.max(0, x(r.start_ns)) - 0.5)" :height="ROW - 1"
            :fill="CAT_COLOR[r.cat]" :opacity="selected === r.i || hovered === r ? 1 : 0.8" :stroke="selected === r.i ? '#fff' : 'none'" />
        </g>
        <rect v-if="drag" :x="x(drag[0])" y="0" :width="x(drag[1]) - x(drag[0])" :height="(maxDepth + 1) * ROW" fill="#fff" opacity=".12" />
      </svg>
      <div class="info" data-testid="tl-info">
        <template v-if="hovered">
          <Frame :name="hovered.fn" /> — starts {{ fmtNs(hovered.start_ns) }}, lasts <b>{{ fmtNs(hovered.dur_ns) }}</b>, self {{ fmtNs(hovered.self_ns) }}<template v-if="hovered.line">, called from line {{ hovered.line }}</template>
          <RouterLink :to="{ name: 'function', query: { name: hovered.fn } }">function details →</RouterLink>
        </template>
        <span v-else class="muted">Hover a call for details.</span>
      </div>
      <table class="wf" data-testid="tl-list">
        <thead><tr><th>Call (execution order)</th><th class="num">Start</th><th class="num">Duration</th><th class="num">Self</th><th style="width:34%">Timeline</th></tr></thead>
        <tbody>
          <tr v-for="r in shown" :key="r.i" :class="{ sel: selected === r.i }" data-testid="tl-row" @click="focusOn(r)">
            <td class="callcell" :style="{ paddingLeft: 6 + Math.min(r.depth, 30) * 14 + 'px' }">
              <button v-if="r.kids" type="button" class="tg" :aria-label="collapsed.has(r.i) ? 'expand' : 'collapse'" @click.stop="toggle(r)">{{ collapsed.has(r.i) ? "▸" : "▾" }}</button><span v-else class="tg" />
              <Frame :name="r.fn" />
            </td>
            <td class="num mono">{{ fmtNs(r.start_ns) }}</td>
            <td class="num mono">{{ fmtNs(r.dur_ns) }}</td>
            <td class="num mono muted">{{ fmtNs(r.self_ns) }}</td>
            <td><div class="track"><i :style="{ left: barLeft(r) + '%', width: barWidth(r) + '%', background: CAT_COLOR[r.cat] }" /></div></td>
          </tr>
        </tbody>
      </table>
      <p v-if="!all && listed.length > LIMIT" class="muted">Showing the first {{ LIMIT }} of {{ listed.length }} calls. <button type="button" @click="all = true">Show all</button></p>
    </template>
  </div>
</template>

<style scoped>
.bar2 { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; margin: 6px 0; }
button { background: var(--panel2); color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 3px 10px; cursor: pointer; }
button:disabled { opacity: .4; cursor: default; }
.chart { display: block; background: var(--panel2); border-radius: 4px; cursor: crosshair; user-select: none; }
.info { margin: 8px 0; min-height: 36px; }
.legend { font-size: 11.5px; color: var(--muted); display: inline-flex; gap: 6px; align-items: center; }
.legend i { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
.wf td { vertical-align: top; padding-top: 3px; padding-bottom: 3px; }
.wf tbody tr { cursor: pointer; }
.wf tbody tr:hover, .wf tr.sel { background: var(--panel2); }
.callcell { white-space: nowrap; }
.tg { display: inline-block; width: 18px; padding: 0; background: none; border: none; color: var(--muted); vertical-align: top; }
.callcell :deep(.frame) { vertical-align: top; }
.track { position: relative; height: 10px; margin-top: 4px; background: var(--panel2); border-radius: 3px; }
.track i { position: absolute; top: 0; bottom: 0; border-radius: 3px; }
.warn { color: var(--warn); }
</style>
