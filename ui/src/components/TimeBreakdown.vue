<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { filters, get, type Breakdown } from "../api";
import { CAT_COLOR } from "../categories";
import { fmtNs } from "../format";
import Frame from "./Frame.vue";
import CategoryBar from "./CategoryBar.vue";
import CategoryDonut from "./CategoryDonut.vue";

const props = defineProps<{ scope?: Record<string, string> }>();
const b = ref<Breakdown>();
const error = ref("");
async function load() {
  try { b.value = await get<Breakdown>("/breakdown", props.scope ?? {}, !props.scope?.rid); error.value = ""; }
  catch (e) { error.value = (e as Error).message; }
}
load();
watch(() => [filters.tick, JSON.stringify(props.scope)], load);
const tops = computed(() => (b.value?.categories ?? []).filter((c) => c.key !== "php" && b.value?.top[c.key]?.length));
</script>

<template>
  <p v-if="error" class="err">{{ error }}</p>
  <template v-if="b">
    <p v-if="!b.total_ns" class="empty">No samples in this scope.</p>
    <template v-else>
      <div class="split">
        <CategoryDonut :categories="b.categories" :total="b.total_ns" />
        <CategoryBar :categories="b.categories" class="grow" />
      </div>
      <div class="tops" data-testid="cat-tops" v-if="tops.length">
        <div v-for="c in tops" :key="c.key" :data-cat="c.key">
          <h3><b :style="{ background: CAT_COLOR[c.key] }" /> {{ c.label }}</h3>
          <table><tbody>
            <tr v-for="f in b.top[c.key]" :key="f.fn">
              <td class="mono"><RouterLink :to="{ name: 'function', query: { name: f.fn } }"><Frame :name="f.fn" /></RouterLink></td>
              <td class="num mono">{{ fmtNs(f.self_ns) }}</td>
            </tr>
          </tbody></table>
        </div>
      </div>
    </template>
  </template>
</template>

<style scoped>
.split { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; }
.grow { flex: 1; min-width: 260px; }
.tops { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 4px 24px; margin-top: 12px; }
table { table-layout: fixed; width: 100%; }
td.mono:first-child { overflow: hidden; text-overflow: ellipsis; }
td.num { width: 96px; }
h3 { font-size: 12px; margin: 8px 0 2px; color: var(--muted); font-weight: 600; }
h3 b { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 4px; }
</style>
