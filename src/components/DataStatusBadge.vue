<script setup lang="ts">
/** 数据状态标签：公布值 / 预发值 / 推算值 / 待补 */
import { computed } from 'vue';

const props = defineProps<{
  status: 'published' | 'provisional' | 'projected' | 'pending';
  /** 附加说明，如数据年份 */
  suffix?: string;
}>();

const META = {
  published: { label: '公布值', tone: 'neutral', title: '官方已正式公布的数值' },
  provisional: { label: '预发值', tone: 'warn', title: '当年基数尚未公布，按上一年度值预发，正式公布后会重算' },
  projected: { label: '推算值', tone: 'alert', title: '按增长率推算，非官方数据' },
  pending: { label: '待补充', tone: 'alert', title: '该数据尚未录入，相关路线暂不可用' },
} as const;

const meta = computed(() => META[props.status]);
</script>

<template>
  <span class="badge" :class="`badge-${meta.tone}`" :title="meta.title">
    {{ meta.label }}<template v-if="suffix"><span class="badge-suffix">{{ suffix }}</span></template>
  </span>
</template>

<style scoped>
.badge {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 1px 7px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: 11px;
  line-height: 18px;
  font-weight: 500;
  white-space: nowrap;
  cursor: help;
}

.badge-neutral {
  color: var(--ink-2);
  background: var(--canvas);
  border-color: var(--line);
}

.badge-warn {
  color: var(--warn-ink);
  background: var(--warn-soft);
  border-color: var(--warn-line);
}

.badge-alert {
  color: var(--danger-ink);
  background: var(--danger-soft);
  border-color: var(--danger-line);
}

.badge-suffix {
  font-weight: 400;
  opacity: 0.8;
}
</style>
