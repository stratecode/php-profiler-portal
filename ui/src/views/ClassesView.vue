<script setup lang="ts">
import { ref, watch } from "vue";
import { filters, get, type ClassGraphData } from "../api";
import { fmtNs } from "../format";
import ClassGraph from "../components/ClassGraph.vue";

const g = ref<ClassGraphData>();
const error = ref("");
async function load() {
  try { g.value = await get<ClassGraphData>("/classes", { max_nodes: 1000 }); error.value = ""; }
  catch (e) { error.value = (e as Error).message; }
}
load();
watch(() => filters.tick, load);
</script>

<template>
  <h1>Classes</h1>
  <p class="muted">Pick a class to see who calls it and what it calls. Plain functions are grouped, line width is the share of the selected class's time, colours show what a class mostly waits for.
    <span v-if="g">Measured {{ fmtNs(g.total_ns) }}.</span></p>
  <p v-if="error" class="err">{{ error }}</p>
  <div class="panel" v-if="g"><ClassGraph :graph="g" /></div>
</template>
