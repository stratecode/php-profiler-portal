<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { RouterLink, RouterView } from "vue-router";
import { filters, get, RANGES } from "./api";
import { connectLive, live } from "./live";
import { loadSymbols } from "./frames";

const apps = ref<string[]>([]);
async function loadApps() {
  try {
    const r = await get<{ apps: { app: string }[] }>("/apps", { range: "30d" }, false);
    apps.value = r.apps.map((a) => a.app);
  } catch { /* api not up yet */ }
}
onMounted(() => { loadApps(); connectLive(); });
watch(() => filters.tick, loadApps);
// Declaration sites change rarely: reload when the app filter changes and when new data arrives.
loadSymbols(filters.app);
watch(() => filters.app, (a) => loadSymbols(a));
watch(() => filters.tick, () => loadSymbols(filters.app, true));
</script>

<template>
  <header class="top">
    <strong class="brand">php-profiler <span class="muted">portal</span></strong>
    <nav>
      <RouterLink to="/">Dashboard</RouterLink>
      <RouterLink to="/requests">Requests</RouterLink>
      <RouterLink to="/routes">HTTP calls</RouterLink>
      <RouterLink to="/functions">Functions</RouterLink>
      <RouterLink to="/classes">Classes</RouterLink>
      <RouterLink to="/queries">Queries</RouterLink>
      <RouterLink to="/io">I/O</RouterLink>
      <RouterLink to="/flame">Flame graph</RouterLink>
      <RouterLink to="/live">Live</RouterLink>
    </nav>
    <span class="spacer" />
    <label>App
      <select v-model="filters.app" data-testid="app-select">
        <option value="">all</option>
        <option v-for="a in apps" :key="a" :value="a">{{ a }}</option>
      </select>
    </label>
    <label>Range
      <select v-model="filters.range" data-testid="range-select">
        <option v-for="r in RANGES" :key="r" :value="r">last {{ r }}</option>
      </select>
    </label>
    <span class="dot" :class="{ on: live.connected }" :title="live.connected ? 'live: connected' : 'live: reconnecting'" data-testid="live-dot" />
  </header>
  <main><RouterView :key="filters.app + filters.range" /></main>
</template>

<style scoped>
.top { display: flex; gap: 18px; align-items: center; padding: 10px 20px; border-bottom: 1px solid var(--line); background: var(--panel); position: sticky; top: 0; z-index: 5; flex-wrap: wrap; }
nav { display: flex; gap: 14px; } nav a { color: var(--muted); padding: 4px 2px; } nav a.router-link-exact-active { color: var(--text); border-bottom: 2px solid var(--accent); text-decoration: none; }
.spacer { flex: 1; } label { color: var(--muted); font-size: 12px; display: flex; gap: 6px; align-items: center; }
.dot { width: 9px; height: 9px; border-radius: 50%; background: var(--bad); } .dot.on { background: var(--good); box-shadow: 0 0 6px var(--good); }
main { padding: 18px 20px 40px; max-width: 1400px; margin: 0 auto; }
</style>
