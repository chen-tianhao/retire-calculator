<script setup lang="ts">
/** 可折叠分组 */
import { ref } from 'vue';

const props = withDefaults(
  defineProps<{ title: string; step?: string; subtitle?: string; defaultOpen?: boolean }>(),
  { defaultOpen: true },
);

const open = ref(props.defaultOpen);
</script>

<template>
  <section class="card">
    <button type="button" class="card-head" :aria-expanded="open" @click="open = !open">
      <span class="head-left">
        <span v-if="step" class="step">{{ step }}</span>
        <span class="head-text">
          <span class="title">{{ title }}</span>
          <span v-if="subtitle" class="subtitle">{{ subtitle }}</span>
        </span>
      </span>
      <svg class="chevron" :class="{ rotated: open }" width="14" height="9" viewBox="0 0 14 9" aria-hidden="true">
        <path d="M1 1l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    <div v-show="open" class="card-body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.card {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  overflow: hidden;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  width: 100%;
  padding: 14px 16px;
  border: 0;
  background: transparent;
  text-align: left;
}

.head-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.head-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.title {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--ink);
}

.subtitle {
  font-size: var(--fs-xs);
  color: var(--ink-3);
  margin-top: 1px;
}

.chevron {
  flex-shrink: 0;
  color: var(--ink-3);
  transition: transform 0.2s;
}

.chevron.rotated {
  transform: rotate(180deg);
}

.card-body {
  padding: 0 16px 8px;
  border-top: 1px solid var(--line);
}
</style>
