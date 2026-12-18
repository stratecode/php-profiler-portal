<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { ClassGraphData } from "../api";
import { CAT_COLOR } from "../categories";
import { fmtNs, fmtPct } from "../format";
import { defaultCenter, focusOn, shortName, splitClass } from "../graph";

/**
 * One class at a time: who calls it on the left, what it calls on the right. Click a box to move there.
 * A whole-program graph of hundreds of classes cannot be read; a neighbourhood can.
 */
const props = defineProps<{ graph: ClassGraphData }>();
const history = ref<string[]>([]);
const center = ref("");
const query = ref("");

function reset() {
  center.value = defaultCenter(props.graph);
  history.value = [];
  query.value = "";
}
watch(() => props.graph, reset, { immediate: true });

const focus = computed(() => focusOn(props.graph, center.value));
const total = computed(() => Math.max(1, focus.value?.center.incl_ns ?? 1));
const top = computed(() => props.graph.nodes.slice().sort((a, b) => b.incl_ns - a.incl_ns).slice(0, 8));
function go(name: string) {
  if (!name || name === center.value || !props.graph.nodes.some((n) => n.name === name)) return;
  history.value.push(center.value);
  center.value = name;
  query.value = "";
}
const back = () => { const p = history.value.pop(); if (p) center.value = p; };
function search() {
  const q = query.value.trim().toLowerCase();
  const hit = props.graph.nodes.find((n) => n.name.toLowerCase() === q) ?? props.graph.nodes.find((n) => n.name.toLowerCase().includes(q));
  if (hit) go(hit.name);
}

// Geometry (SVG units).
const BW = 300, BH = 54, GAP = 10, CW = 320, CH = 96, X0 = 0, X1 = 380, X2 = 760, W = 1060, PAD = 6;
const rows = computed(() => {
  const f = focus.value;
  if (!f) return 0;
  const l = f.callers.length + (f.moreCallers.count ? 1 : 0), r = f.callees.length + (f.moreCallees.count ? 1 : 0);
  return Math.max(l, r, 1);
});
const H = computed(() => rows.value * (BH + GAP) - GAP);
const cy = computed(() => H.value / 2);
const slotY = (i: number, n: number) => cy.value - (n * (BH + GAP) - GAP) / 2 + i * (BH + GAP);
const callerN = computed(() => (focus.value ? focus.value.callers.length + (focus.value.moreCallers.count ? 1 : 0) : 0));
const calleeN = computed(() => (focus.value ? focus.value.callees.length + (focus.value.moreCallees.count ? 1 : 0) : 0));
const strokeW = (ns: number) => 1.5 + 12 * Math.sqrt(Math.min(1, ns / total.value));
const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const dx = (x2 - x1) / 2;
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
};
const label = (name: string) => shortName(name, 34);
</script>

<template>
  <div class="cg" data-testid="class-graph">
    <p v-if="!graph.nodes.length" class="empty">No classes in this scope.</p>
    <template v-else-if="focus">
      <div class="bar2">
        <button type="button" :disabled="!history.length" data-testid="cg-back" @click="back">← Back</button>
        <input v-model="query" list="cg-classes" placeholder="Find a class…" data-testid="cg-search" @change="search" @keydown.enter="search" />
        <datalist id="cg-classes"><option v-for="n in graph.nodes" :key="n.name" :value="n.name" /></datalist>
        <span class="chips">
          <button v-for="n in top" :key="n.name" type="button" class="chip2" :class="{ on: n.name === center }" :title="n.name" @click="go(n.name)">{{ shortName(n.name, 22) }}</button>
        </span>
      </div>
      <div class="heads muted"><span>Called by</span><span>Selected class</span><span>Calls</span></div>
      <svg :viewBox="`${-PAD} ${-PAD} ${W + PAD * 2} ${H + PAD * 2}`" width="100%" role="img" aria-label="Class neighbourhood">
        <!-- edges -->
        <g fill="none" stroke="var(--muted)">
          <path v-for="(c, i) in focus.callers" :key="'ci' + c.node.name" data-testid="cg-edge" opacity=".35"
            :stroke-width="strokeW(c.edge.ns)" :d="curve(X0 + BW, slotY(i, callerN) + BH / 2, X1, cy)">
            <title>{{ c.node.name }} → {{ center }}: {{ fmtNs(c.edge.ns) }} ({{ fmtPct(c.edge.ns / total) }} of {{ center }}'s time)</title>
          </path>
          <path v-for="(c, i) in focus.callees" :key="'co' + c.node.name" data-testid="cg-edge" opacity=".35"
            :stroke-width="strokeW(c.edge.ns)" :d="curve(X1 + CW, cy, X2, slotY(i, calleeN) + BH / 2)">
            <title>{{ center }} → {{ c.node.name }}: {{ fmtNs(c.edge.ns) }} ({{ fmtPct(c.edge.ns / total) }} of {{ center }}'s time)</title>
          </path>
        </g>
        <!-- callers -->
        <g v-for="(c, i) in focus.callers" :key="'bi' + c.node.name" class="nb" data-testid="cg-node" :data-cat="c.node.category" :data-side="'caller'"
          :transform="`translate(${X0},${slotY(i, callerN)})`" @click="go(c.node.name)">
          <rect :width="BW" :height="BH" rx="7" fill="var(--panel2)" :stroke="CAT_COLOR[c.node.category]" stroke-width="1.5" />
          <rect :width="5" :height="BH" rx="2" :fill="CAT_COLOR[c.node.category]" />
          <text x="14" y="21" class="nm"><tspan class="ns">{{ splitClass(label(c.node.name)).ns }}</tspan>{{ splitClass(label(c.node.name)).base }}</text>
          <text x="14" y="38" class="sub">{{ fmtNs(c.edge.ns) }} · {{ fmtPct(c.edge.ns / total) }} of the selected class</text>
          <rect :x="14" :y="BH - 7" :width="(BW - 28) * Math.min(1, c.edge.ns / total)" height="3" rx="1.5" fill="var(--muted)" opacity=".7" />
          <title>{{ c.node.name }}&#10;calls {{ center }} for {{ fmtNs(c.edge.ns) }} · total {{ fmtNs(c.node.incl_ns) }}, self {{ fmtNs(c.node.self_ns) }}</title>
        </g>
        <g v-if="focus.moreCallers.count" :transform="`translate(${X0},${slotY(focus.callers.length, callerN)})`">
          <rect :width="BW" :height="BH" rx="7" fill="none" stroke="var(--line)" stroke-dasharray="4 4" />
          <text x="14" y="32" class="sub">+{{ focus.moreCallers.count }} more callers · {{ fmtNs(focus.moreCallers.ns) }}</text>
        </g>
        <!-- selected -->
        <g :transform="`translate(${X1},${cy - CH / 2})`" data-testid="cg-center">
          <rect :width="CW" :height="CH" rx="9" fill="var(--panel2)" :stroke="CAT_COLOR[focus.center.category]" stroke-width="2.5" />
          <text x="16" y="28" class="nm big"><tspan class="ns">{{ splitClass(label(focus.center.name)).ns }}</tspan>{{ splitClass(label(focus.center.name)).base }}</text>
          <text x="16" y="52" class="sub">total {{ fmtNs(focus.center.incl_ns) }} · {{ fmtPct(focus.center.incl_ns / graph.total_ns) }} of measured time</text>
          <text x="16" y="70" class="sub">self {{ fmtNs(focus.center.self_ns) }} · {{ fmtNs(Math.max(0, focus.center.incl_ns - focus.center.self_ns)) }} in callees</text>
          <rect :x="16" :y="CH - 12" :width="(CW - 32) * Math.min(1, focus.center.self_ns / total)" height="4" rx="2" :fill="CAT_COLOR[focus.center.category]" />
          <title>{{ focus.center.name }}</title>
        </g>
        <!-- callees -->
        <g v-for="(c, i) in focus.callees" :key="'bo' + c.node.name" class="nb" data-testid="cg-node" :data-cat="c.node.category" :data-side="'callee'"
          :transform="`translate(${X2},${slotY(i, calleeN)})`" @click="go(c.node.name)">
          <rect :width="BW" :height="BH" rx="7" fill="var(--panel2)" :stroke="CAT_COLOR[c.node.category]" stroke-width="1.5" />
          <rect :width="5" :height="BH" rx="2" :fill="CAT_COLOR[c.node.category]" />
          <text x="14" y="21" class="nm"><tspan class="ns">{{ splitClass(label(c.node.name)).ns }}</tspan>{{ splitClass(label(c.node.name)).base }}</text>
          <text x="14" y="38" class="sub">{{ fmtNs(c.edge.ns) }} · {{ fmtPct(c.edge.ns / total) }} of the selected class</text>
          <rect :x="14" :y="BH - 7" :width="(BW - 28) * Math.min(1, c.edge.ns / total)" height="3" rx="1.5" fill="var(--muted)" opacity=".7" />
          <title>{{ c.node.name }}&#10;called by {{ center }} for {{ fmtNs(c.edge.ns) }} · total {{ fmtNs(c.node.incl_ns) }}, self {{ fmtNs(c.node.self_ns) }}</title>
        </g>
        <g v-if="focus.moreCallees.count" :transform="`translate(${X2},${slotY(focus.callees.length, calleeN)})`">
          <rect :width="BW" :height="BH" rx="7" fill="none" stroke="var(--line)" stroke-dasharray="4 4" />
          <text x="14" y="32" class="sub">+{{ focus.moreCallees.count }} more callees · {{ fmtNs(focus.moreCallees.ns) }}</text>
        </g>
      </svg>
      <p v-if="!focus.callers.length" class="muted">Nobody calls this class: it is an entry point.</p>
      <p v-if="!focus.callees.length" class="muted">It calls no other class.</p>
      <p class="muted">Click a box to move there. Line width and bars are the share of the selected class's time. Colour: what the class mostly waits for.</p>
    </template>
    <p v-if="graph.hidden_nodes" class="muted">{{ graph.hidden_nodes }} lighter classes hidden.</p>
  </div>
</template>

<style scoped>
.bar2 { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.bar2 input { background: var(--panel2); color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 5px 10px; min-width: 240px; }
button { background: var(--panel2); color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 4px 10px; cursor: pointer; }
button:disabled { opacity: .4; cursor: default; }
.chips { display: flex; gap: 6px; flex-wrap: wrap; }
.chip2 { font: 12px var(--mono); border-radius: 999px; padding: 2px 10px; }
.chip2.on { border-color: var(--accent); color: var(--accent); }
.heads { display: grid; grid-template-columns: 300fr 320fr 300fr; gap: 80px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 4px; }
.nm { font: 600 13px var(--mono); fill: var(--text); }
.nm.big { font-size: 15px; }
.ns { fill: var(--muted); font-weight: 400; }
.sub { font: 11.5px var(--mono); fill: var(--muted); }
.nb { cursor: pointer; }
.nb:hover rect:first-child { fill: var(--panel); }
</style>
