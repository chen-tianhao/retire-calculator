<script setup lang="ts">
/** 数据来源小字 —— 12px，正文下方，格式固定 */
defineProps<{
  source?: string | null;
  publishedAt?: string | null;
  url?: string | null;
  note?: string | null;
}>();
</script>

<template>
  <p class="source-note">
    <template v-if="source">数据来源：{{ source }}<template v-if="publishedAt"> · {{ publishedAt }}</template></template>
    <template v-else>数据来源待补充</template>
    <a v-if="url" :href="url" target="_blank" rel="noopener noreferrer" class="source-link">原文</a>
    <span v-if="note" class="source-extra">（{{ note }}）</span>
  </p>
</template>

<style scoped>
.source-note {
  margin-top: 4px;
  font-size: var(--fs-xs);
  line-height: 1.5;
  color: var(--ink-3);
}

.source-link {
  margin-left: 6px;
  color: var(--accent);
  white-space: nowrap;
}

.source-extra {
  display: block;
  color: var(--ink-3);
}
</style>
