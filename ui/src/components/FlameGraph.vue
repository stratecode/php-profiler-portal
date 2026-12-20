<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import type { FlameNode } from "../api";
import { fmtNs, fmtPct, hueFor } from "../format";
import Frame from "./Frame.vue";

const props = defineProps<{ root: FlameNode }>();

const W = 1200, ROW = 18;
// zoom path: indices of children from the root
const path = ref<number[]>([]);
watch(() => props.root, () => (path.value = []));

const focus = computed(() => {
  let n = props.root;
  for (const i of path.value) n = n.children[i] ?? n;
  return n;
});

interface Box { node: FlameNode; x: number; w: number; depth: number; path: number[] }
const boxes = computed(() => {
  const out: Box[] = [];
  const total = focus.value.value || 1;
  let maxDepth = 0;
  const walk = (n: FlameNode, x: number, depth: number, p: number[]) => {
    const w = (n.value / total) * W;
    if (w < 0.6) return;
    out.push({ node: n, x, w, depth, path: p });
    maxDepth = Math.max(maxDepth, depth);
    let cx = x;
    n.children.forEach((c, i) => { walk(c, cx, depth + 1, [...p, i]); cx += (c.value / total) * W; });
  };
  walk(focus.value, 0, 0, []);
  return { out, height: (maxDepth + 1) * ROW };
});

const hovered = ref<Box | null>(null);
const total = computed(() => props.root.value || 1);
const crumbs = computed(() => {
  const names = [props.root.name];
  let n = props.root;
  for (const i of path.value) { n = n.children[i]!; names.push(n.name); }
  return names;
});
const label = (b: Box) => (b.w > 40 ? b.node.name.slice(0, Math.floor(b.w / 6.4)) : "");
function zoom(b: Box) { path.value = [...path.value, ...b.path]; }
</script>

<template>
  <div data-testid="flame">
    <div class="muted crumbs">
      <button :disabled="!path.length" @click="path = []">reset zoom</button>
      <button :disabled="!path.length" @click="path = path.slice(0, -1)">up</button>
      <span class="mono">{{ crumbs.slice(-3).join(" › ") }}</span>
    </div>
    <svg :viewBox="`0 0 ${W} ${boxes.height}`" width="100%" :height="boxes.height * 0.9" preserveAspectRatio="none" style="display:block;background:var(--panel2);border-radius:4px">
      <g v-for="(b, i) in boxes.out" :key="i" @mouseenter="hovered = b" @click="b.node.children.length && zoom(b)" style="cursor:pointer">
        <rect :x="b.x" :y="b.depth * ROW" :width="b.w - 0.5" :height="ROW - 1" :fill="`hsl(${hueFor(b.node.name)} 70% ${hovered === b ? 62 : 50}%)`" />
        <text :x="b.x + 3" :y="b.depth * ROW + 12.5" font-size="11" fill="#1a1205" font-family="ui-monospace,monospace">{{ label(b) }}</text>
      </g>
    </svg>
    <div class="info mono" data-testid="flame-info">
      <template v-if="hovered">
        <Frame :name="hovered.node.name" /> — inclusive {{ fmtNs(hovered.node.value) }} ({{ fmtPct(hovered.node.value / total) }}),
        self {{ fmtNs(hovered.node.self) }}
        <RouterLink v-if="hovered.node !== root" :to="{ name: 'function', query: { name: hovered.node.name } }">function details →</RouterLink>
      </template>
      <span v-else class="muted">Hover a frame for details, click to zoom. Width = inclusive time, exact (every call is measured, not sampled).</span>
    </div>
  </div>
</template>

<style scoped>
.crumbs { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; font-size: 12px; }
.info { margin-top: 8px; min-height: 20px; }
</style>
