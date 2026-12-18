<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from "vue";
import { feed, pushFilter, startFeed, stopFeed } from "../liveFeed";
import RequestsTable from "../components/RequestsTable.vue";

onMounted(startFeed);
onUnmounted(stopFeed);

let t: ReturnType<typeof setTimeout> | undefined;
watch(() => ({ ...feed.filter }), () => { clearTimeout(t); t = setTimeout(pushFilter, 300); });
const active = computed(() => Object.values(feed.filter).some((v) => v));
function clearFilters() { feed.filter.method = feed.filter.url = feed.filter.status = feed.filter.fn = ""; }
</script>

<template>
  <h1>Live <span class="muted">— requests as they are ingested</span></h1>
  <div class="toolbar">
    <span :class="feed.connected ? '' : 'err'" data-testid="live-state">{{ feed.connected ? "connected" : "reconnecting…" }}</span>
    <button @click="feed.paused = !feed.paused">{{ feed.paused ? "resume" : "pause" }}</button>
    <button @click="feed.rows = []">clear</button>
    <span class="muted" data-testid="live-count">{{ feed.rows.length }} shown</span>
  </div>
  <div class="toolbar" data-testid="live-filters">
    <label class="muted">URL / route <input v-model.trim="feed.filter.url" placeholder="/orders" data-testid="live-url" style="width:170px" /></label>
    <label class="muted">Class or method <input v-model.trim="feed.filter.fn" placeholder="OrderRepository::find" data-testid="live-fn" style="width:220px" /></label>
    <label class="muted">Method
      <select v-model="feed.filter.method" data-testid="live-method"><option value="">all</option><option v-for="m in ['GET','POST','PUT','PATCH','DELETE']" :key="m" :value="m">{{ m }}</option></select></label>
    <label class="muted">Status
      <select v-model="feed.filter.status" data-testid="live-status"><option value="">all</option><option>2xx</option><option>3xx</option><option>4xx</option><option>5xx</option></select></label>
    <button v-if="active" @click="clearFilters" data-testid="live-clear-filters">clear filters</button>
  </div>
  <p v-if="feed.filter.fn" class="muted" style="margin:0 0 10px">Class/method filters look into the call paths, so matching requests show up about a second later.</p>
  <div class="panel" data-testid="live-list"><RequestsTable :rows="feed.rows" /></div>
</template>
