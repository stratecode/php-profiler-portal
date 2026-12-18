<script setup lang="ts">
import { ref } from "vue";
import { get, type ClassGraphData } from "../api";
import ClassGraph from "./ClassGraph.vue";

const props = defineProps<{ scope: Record<string, string> }>();
const g = ref<ClassGraphData>();
const error = ref("");
get<ClassGraphData>("/classes", { ...props.scope, max_nodes: 1000 }, !props.scope.rid).then((r) => (g.value = r)).catch((e) => (error.value = e.message));
</script>

<template>
  <p v-if="error" class="err">{{ error }}</p>
  <ClassGraph v-if="g" :graph="g" />
</template>
