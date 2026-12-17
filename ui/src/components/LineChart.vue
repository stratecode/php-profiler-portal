<script setup lang="ts">
import { computed, ref } from "vue";

const props = defineProps<{
  x: number[]; // epoch seconds
  series: { label: string; color: string; values: number[] }[];
  format: (v: number) => string;
  bars?: boolean;
}>();

const W = 640, H = 190, L = 52, R = 10, T = 8, B = 22;
const max = computed(() => Math.max(1e-9, ...props.series.flatMap((s) => s.values)));
const px = (i: number) => L + (props.x.length < 2 ? 0 : (i / (props.x.length - 1)) * (W - L - R));
const py = (v: number) => T + (1 - v / max.value) * (H - T - B);
const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(" ");
const ticks = computed(() => [0, 0.5, 1].map((f) => ({ y: py(max.value * f), label: props.format(max.value * f) })));
const timeLabel = (t: number) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
const xt = computed(() => [0, Math.floor((props.x.length - 1) / 2), props.x.length - 1].filter((i) => i >= 0 && props.x[i] !== undefined));

const hover = ref<number | null>(null);
function move(e: MouseEvent) {
  const r = (e.currentTarget as SVGElement).getBoundingClientRect();
  const xr = ((e.clientX - r.left) / r.width) * W;
  const n = props.x.length;
  hover.value = n < 2 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((xr - L) / (W - L - R)) * (n - 1))));
}
const bw = computed(() => Math.max(1, (W - L - R) / Math.max(1, props.x.length) - 1));
</script>

<template>
  <div>
    <svg :viewBox="`0 0 ${W} ${H}`" width="100%" @mousemove="move" @mouseleave="hover = null" style="display:block">
      <g v-for="t in ticks" :key="t.y">
        <line :x1="L" :x2="W - R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-dasharray="2 3" />
        <text :x="L - 6" :y="t.y + 4" text-anchor="end" fill="var(--muted)" font-size="10">{{ t.label }}</text>
      </g>
      <text v-for="(i, n) in xt" :key="i" :x="px(i)" :y="H - 6" :text-anchor="n === 0 ? 'start' : n === xt.length - 1 ? 'end' : 'middle'" fill="var(--muted)" font-size="10">{{ timeLabel(x[i]!) }}</text>
      <template v-for="s in series" :key="s.label">
        <template v-if="bars">
          <rect v-for="(v, i) in s.values" :key="i" :x="px(i) - bw / 2" :y="py(v)" :width="bw" :height="Math.max(0, H - B - py(v))" :fill="s.color" opacity=".85" />
        </template>
        <path v-else :d="path(s.values)" fill="none" :stroke="s.color" stroke-width="1.8" />
      </template>
      <line v-if="hover !== null" :x1="px(hover)" :x2="px(hover)" :y1="T" :y2="H - B" stroke="var(--muted)" />
    </svg>
    <div class="legend muted">
      <span v-for="s in series" :key="s.label"><i :style="{ background: s.color }" />{{ s.label }}<template v-if="hover !== null"> {{ format(s.values[hover] ?? 0) }}</template></span>
      <span v-if="hover !== null" class="at">{{ timeLabel(x[hover]!) }}</span>
    </div>
  </div>
</template>

<style scoped>
.legend { display: flex; gap: 16px; font-size: 12px; margin-top: 4px; flex-wrap: wrap; }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; }
.at { margin-left: auto; }
</style>
