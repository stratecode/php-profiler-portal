<script setup lang="ts">
import { ref, watch } from "vue";
import { filters, get, type FlameNode } from "../api";
import { fmtNs } from "../format";
import FlameGraph from "../components/FlameGraph.vue";

const root = ref<FlameNode>();
const paths = ref(0);
const error = ref("");
async function load() {
  try { const r = await get<{ flame: FlameNode; paths: number }>("/flame"); root.value = r.flame; paths.value = r.paths; error.value = ""; }
  catch (e) { error.value = (e as Error).message; }
}
load();
watch(() => filters.tick, load);
</script>

<template>
  <h1>Flame graph <span class="muted" v-if="root">— {{ fmtNs(root.value) }} across {{ paths }} call paths</span></h1>
  <p v-if="error" class="err">{{ error }}</p>
  <div class="panel" v-if="root && root.value"><FlameGraph :root="root" /></div>
  <div class="panel empty" v-else-if="root">No data in this range.</div>
</template>
