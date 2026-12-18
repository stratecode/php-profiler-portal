<script setup lang="ts">
import { statusClass } from "../format";
defineProps<{ status?: number }>();
</script>
<template><span v-if="status" class="chip" :class="statusClass(status)" data-testid="status">{{ status }}</span><span v-else class="muted">–</span></template>
