<script setup lang="ts">
import { computed, ref } from "vue";
import { formatSql } from "../sqlFormat";

/** A full SQL statement, laid out for reading, with a button that copies the exact text. */
const props = defineProps<{ sql: string }>();
const pretty = computed(() => formatSql(props.sql));
const raw = ref(false);
const copied = ref(false);
async function copy() {
  try {
    await navigator.clipboard.writeText(props.sql);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
  } catch {
    raw.value = true; // no clipboard permission: show the plain text so it can be selected
  }
}
</script>

<template>
  <div class="sqlblock" data-testid="sql-block">
    <div class="bar2">
      <span class="muted">{{ sql.length }} chars</span>
      <label class="muted"><input v-model="raw" type="checkbox" /> raw</label>
      <button type="button" data-testid="sql-copy" @click="copy">{{ copied ? "Copied" : "Copy" }}</button>
    </div>
    <pre class="mono" data-testid="sql-text">{{ raw ? sql : pretty }}</pre>
  </div>
</template>

<style scoped>
.sqlblock { background: var(--panel2); border: 1px solid var(--line); border-radius: 6px; }
.bar2 { display: flex; gap: 12px; justify-content: flex-end; align-items: center; padding: 6px 10px; border-bottom: 1px solid var(--line); font-size: 12px; }
button { background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 4px; padding: 2px 10px; cursor: pointer; }
pre { margin: 0; padding: 10px 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
