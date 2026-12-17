<script setup lang="ts">
import { live } from "../live";
import RequestsTable from "../components/RequestsTable.vue";
</script>

<template>
  <h1>Live <span class="muted">— requests as they are ingested</span></h1>
  <div class="toolbar">
    <span :class="live.connected ? '' : 'err'">{{ live.connected ? "connected" : "reconnecting…" }}</span>
    <button @click="live.paused = !live.paused">{{ live.paused ? "resume" : "pause" }}</button>
    <button @click="live.recent = []">clear</button>
    <span class="muted">{{ live.recent.length }} shown</span>
  </div>
  <div class="panel" data-testid="live-list"><RequestsTable :rows="live.recent" /></div>
</template>
