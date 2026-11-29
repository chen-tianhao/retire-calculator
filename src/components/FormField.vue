<script setup lang="ts">
/** 表单字段容器：标签 + 问号图标 + 控件 + 提示/错误 */
import { computed } from 'vue';
import FieldHelp from './FieldHelp.vue';

const props = defineProps<{
  label: string;
  forId: string;
  required?: boolean;
  hint?: string;
  help?: { define?: string; path?: string; caution?: string };
  errors?: string[];
  warnings?: string[];
  /** 右侧附加信息，如单位 */
  unit?: string;
}>();

const firstError = computed(() => props.errors?.[0] ?? '');
const firstWarn = computed(() => props.warnings?.[0] ?? '');
</script>

<template>
  <div class="form-field" :class="{ 'is-error': !!firstError }">
    <div class="label-row">
      <!-- 问号紧贴字段名右侧，不甩到行尾：它解释的是这个字段，不是这一行 -->
      <span class="label-main">
        <label :for="forId">
          {{ label }}<span v-if="required" class="req" aria-hidden="true">*</span>
        </label>
        <FieldHelp v-if="help" :label="label" v-bind="help" />
      </span>
      <span v-if="unit" class="unit">{{ unit }}</span>
    </div>

    <slot />

    <p v-if="hint && !firstError" class="hint">{{ hint }}</p>
    <p v-if="firstError" class="msg msg-error" role="alert">{{ firstError }}</p>
    <p v-else-if="firstWarn" class="msg msg-warn">{{ firstWarn }}</p>
  </div>
</template>

<style scoped>
.form-field {
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}

.form-field:last-child {
  border-bottom: 0;
  padding-bottom: 4px;
}

.label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: 8px;
}

.label-main {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

label {
  font-size: var(--fs-base);
  font-weight: 500;
  color: var(--ink);
}

.req {
  margin-left: 3px;
  color: var(--danger-ink);
}

.label-main label {
  line-height: 1.4;
}

.unit {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.hint {
  margin-top: 6px;
  font-size: var(--fs-xs);
  line-height: 1.5;
  color: var(--ink-3);
}

.msg {
  margin-top: 6px;
  font-size: var(--fs-sm);
  line-height: 1.5;
}

.msg-error {
  color: var(--danger-ink);
}

.msg-warn {
  color: var(--warn-ink);
}
</style>
