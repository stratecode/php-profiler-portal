<script setup lang="ts">
import { ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { filters, get, type RouteBreakdown } from "../api";
import { fmtNs } from "../format";
import CategoryBar from "./CategoryBar.vue";

const rows = ref<RouteBreakdown[]>([]);
const error = ref("");
async function load() {
  try { rows.value = (await get<{ routes: RouteBreakdown[] }>("/breakdown/routes", { limit: 8 })).routes; error.value = ""; }
  catch (e) { error.value = (e as Error).message; }
}
load();
watch(() => filters.tick, load);
</script>

<template>
  <p v-if="error" class="err">{{ error }}</p>
  <p v-else-if="!rows.length" class="empty">No HTTP calls with call paths yet.</p>
  <table v-else data-testid="route-breakdown"><tbody>
    <tr v-for="r in rows" :key="r.method + r.route">
      <td class="mono"><span class="method" style="margin-right:6px">{{ r.method }}</span><RouterLink :to="{ name: 'route', query: { method: r.method, route: r.route } }">{{ r.route }}</RouterLink></td>
      <td class="num mono">{{ fmtNs(r.total_ns) }}</td>
      <td style="width:46%"><CategoryBar :categories="r.categories" compact /></td>
    </tr>
  </tbody></table>
</template>
