<script setup lang="ts">
import { ref, watch } from "vue";
import { filters, get, type IoFunction, type IoTarget } from "../api";
import { fmtBytes, fmtInt, fmtNs } from "../format";
import IoTable from "../components/IoTable.vue";

const tab = ref<"http" | "file">("http");
const targets = ref<IoTarget[]>([]);
const functions = ref<IoFunction[]>([]);
const sort = ref("time_ns");
const q = ref("");
const error = ref("");
let t: ReturnType<typeof setTimeout>;

async function load() {
  try {
    const r = await get<{ targets: IoTarget[]; functions: IoFunction[] }>("/io", { kind: tab.value, sort: sort.value, q: q.value, limit: 200 });
    targets.value = r.targets; functions.value = r.functions; error.value = "";
  } catch (e) { error.value = (e as Error).message; }
}
load();
watch([tab, sort], load);
watch(q, () => { clearTimeout(t); t = setTimeout(load, 250); });
watch(() => filters.tick, load);
</script>

<template>
  <h1>File and HTTP I/O</h1>
  <div class="toolbar">
    <button :class="{ on: tab === 'http' }" @click="tab = 'http'" data-testid="tab-http">External HTTP</button>
    <button :class="{ on: tab === 'file' }" @click="tab = 'file'" data-testid="tab-file">Files</button>
    <input v-model="q" placeholder="filter by URL / path…" style="width:260px" data-testid="io-filter" />
    <label class="muted">Sort
      <select v-model="sort"><option value="time_ns">total time</option><option value="calls">calls</option><option value="errors">errors</option><option value="bytes_read">bytes read</option><option value="bytes_written">bytes written</option><option value="requests">requests</option></select>
    </label>
  </div>
  <p v-if="error" class="err">{{ error }}</p>
  <div class="panel" style="margin-bottom:14px"><IoTable :rows="targets" /></div>
  <div class="panel" data-testid="io-functions"><h2>Totals per PHP function</h2>
    <table><thead><tr><th>Function</th><th class="num">Calls</th><th class="num">Total</th><th class="num">Errors</th><th class="num">Read</th><th class="num">Written</th><th class="num">Requests</th></tr></thead><tbody>
      <tr v-for="f in functions" :key="f.function"><td class="mono">{{ f.function }}</td><td class="num">{{ fmtInt(f.calls) }}</td><td class="num">{{ fmtNs(f.time_ns) }}</td>
        <td class="num" :class="{ err: f.errors > 0 }">{{ f.errors ? fmtInt(f.errors) : "0" }}</td><td class="num">{{ fmtBytes(f.bytes_read) }}</td><td class="num">{{ fmtBytes(f.bytes_written) }}</td><td class="num">{{ fmtInt(f.requests) }}</td></tr>
      <tr v-if="!functions.length"><td colspan="7" class="empty">Nothing in this range.</td></tr>
    </tbody></table>
  </div>
  <p class="muted" style="margin-top:10px">Per-target rows come from the extension's 100 slowest paths/URLs per request, so they are a lower bound; per-function totals are complete. Credentials, query strings and fragments are stripped from URLs; numeric ids, UUIDs and hashes in the path are grouped as <span class="mono">{id}</span>. curl_multi and redirects are not tracked.</p>
</template>
