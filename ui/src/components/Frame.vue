<script setup lang="ts">
import { computed } from "vue";
import { parseFrame, splitPath, symbolOf } from "../frames";

/** A call-tree frame as class, method, file and line. */
const props = defineProps<{ name: string }>();
const f = computed(() => parseFrame(props.name));
const sym = computed(() => (f.value.kind === "php" ? symbolOf(props.name) : undefined));
const where = computed(() => {
  if (f.value.kind === "include") return { ...splitPath(f.value.member), line: 0, full: f.value.member };
  if (sym.value) return { ...splitPath(sym.value.file), line: sym.value.line, full: `${sym.value.file}:${sym.value.line}` };
  return null;
});
</script>

<template>
  <span class="frame" :data-kind="f.kind" data-testid="frame">
    <span class="title mono">
      <b v-if="f.kind === 'include'" class="tag">include</b>
      <b v-else-if="f.kind === 'sql'" class="tag sql">SQL{{ f.detail === "prepare" ? " prepare" : "" }}</b>
      <template v-if="f.kind === 'php'">
        <span class="ns">{{ f.ns }}</span><span v-if="f.cls" class="cls">{{ f.cls }}<span class="ns">::</span></span><span class="member">{{ f.member }}</span>
      </template>
      <span v-else-if="f.kind === 'sql'" class="sqltext">{{ f.member }}</span>
      <span v-else class="member">{{ where?.base }}</span>
    </span>
    <span v-if="where" class="where mono" :title="where.full" data-testid="frame-where">
      <span class="dir">{{ where.dir }}</span>{{ f.kind === "include" ? "" : where.base }}<span v-if="where.line" class="ln">:{{ where.line }}</span>
    </span>
    <span v-else-if="f.kind === 'php'" class="where mono internal" title="No declaration reported (internal function, or the extension did not send it yet)">internal / unknown</span>
  </span>
</template>

<style scoped>
.frame { display: inline-flex; flex-direction: column; gap: 1px; min-width: 0; max-width: 100%; }
.title { overflow-wrap: anywhere; }
.ns { color: var(--muted); }
.cls { color: var(--text); font-weight: 600; }
.member { color: var(--text); font-weight: 600; }
.where { font-size: 11.5px; color: var(--muted); overflow-wrap: anywhere; }
.where .dir { opacity: .75; }
.where .ln { color: var(--accent); }
.internal { font-style: italic; opacity: .6; }
.tag { font: 600 10.5px var(--mono); text-transform: uppercase; letter-spacing: .04em; padding: 1px 6px; border-radius: 999px; background: var(--panel2); border: 1px solid var(--line); margin-right: 6px; color: var(--muted); }
.tag.sql { color: var(--warn); border-color: var(--warn); }
.sqltext { color: var(--text); }
</style>
