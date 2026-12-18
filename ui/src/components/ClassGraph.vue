<script setup lang="ts">
import { computed, ref } from "vue";
import type { ClassGraphData } from "../api";
import { CAT_COLOR } from "../categories";
import { fmtNs, fmtPct } from "../format";
import { layout, NODE_H, NODE_W, shortName } from "../graph";

const props = defineProps<{ graph: ClassGraphData }>();
const L = computed(() => layout(props.graph));
const byName = computed(() => new Map(L.value.nodes.map((n) => [n.name, n])));
const maxNs = computed(() => Math.max(1, ...props.graph.edges.map((e) => e.ns)));
const hot = ref("");
const pad = 8;

function path(from: string, to: string): string {
  const a = byName.value.get(from)!, b = byName.value.get(to)!;
  const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
  const dx = Math.max(40, Math.abs(x2 - x1) / 2);
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
}
const edges = computed(() => props.graph.edges.filter((e) => byName.value.has(e.from) && byName.value.has(e.to)));
const related = (name: string) => !hot.value || name === hot.value || edges.value.some((e) => (e.from === hot.value && e.to === name) || (e.to === hot.value && e.from === name));
</script>

<template>
  <div class="cg" data-testid="class-graph">
    <p v-if="!graph.nodes.length" class="empty">No classes in this scope.</p>
    <div v-else class="scroll">
      <svg :viewBox="`${-pad} ${-pad} ${L.width + pad * 2} ${L.height + pad * 2}`" width="100%" :style="{ minWidth: Math.min(L.width + pad * 2, 1000) + 'px', maxWidth: (L.width + pad * 2) * 1.3 + 'px' }" role="img" aria-label="Class call graph">
        <g fill="none">
          <path v-for="e in edges" :key="e.from + '>' + e.to" :d="path(e.from, e.to)" data-testid="cg-edge"
            stroke="var(--muted)" :stroke-width="1 + 9 * Math.sqrt(e.ns / maxNs)"
            :opacity="hot ? (e.from === hot || e.to === hot ? 0.8 : 0.07) : 0.32">
            <title>{{ e.from }} → {{ e.to }}: {{ fmtNs(e.ns) }} ({{ fmtPct(e.ns / graph.total_ns) }} of measured time), {{ e.calls }} call path{{ e.calls === 1 ? "" : "s" }}</title>
          </path>
        </g>
        <g v-for="n in L.nodes" :key="n.name" :transform="`translate(${n.x},${n.y})`" data-testid="cg-node" :data-cat="n.category"
          :opacity="related(n.name) ? 1 : 0.25" @mouseenter="hot = n.name" @mouseleave="hot = ''">
          <rect :width="NODE_W" :height="NODE_H" rx="6" fill="var(--panel2)" :stroke="CAT_COLOR[n.category]" stroke-width="1.5" />
          <rect :width="5" :height="NODE_H" rx="2" :fill="CAT_COLOR[n.category]" />
          <rect :x="10" :y="NODE_H - 6" :width="(NODE_W - 20) * Math.min(1, n.incl_ns / graph.total_ns)" height="3" rx="1.5" fill="var(--muted)" opacity=".6" />
          <text x="12" y="15" class="nm">{{ shortName(n.name) }}</text>
          <text x="12" y="28" class="sub">{{ fmtNs(n.incl_ns) }} · self {{ fmtNs(n.self_ns) }}</text>
          <title>{{ n.name }}
total {{ fmtNs(n.incl_ns) }} ({{ fmtPct(n.incl_ns / graph.total_ns) }}) · self {{ fmtNs(n.self_ns) }}</title>
        </g>
      </svg>
    </div>
    <p v-if="graph.hidden_nodes" class="muted">{{ graph.hidden_nodes }} lighter classes hidden.</p>
  </div>
</template>

<style scoped>
.scroll { overflow-x: auto; }
.nm { font: 600 12px var(--mono); fill: var(--text); }
.sub { font: 11px var(--mono); fill: var(--muted); }
g[data-testid="cg-node"] { cursor: default; transition: opacity .1s; }
</style>
