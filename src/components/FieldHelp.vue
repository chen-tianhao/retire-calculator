<script setup lang="ts">
/**
 * 字段帮助：问号图标 + 浮层
 *
 * 规范（设计文档 8.4）：
 *  - 图标 16px，可点击区域 ≥ 44×44px
 *  - 浮层内容固定三段：定义 / 怎么查 / 注意
 *  - 不阻断填写，点击外部关闭
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps<{
  /** 供读屏使用 */
  label: string;
  define?: string;
  path?: string;
  caution?: string;
}>();

const open = ref(false);
const root = ref<HTMLElement | null>(null);

const hasContent = computed(() => !!(props.define || props.path || props.caution));

function toggle() {
  open.value = !open.value;
}

function onDocClick(e: MouseEvent) {
  if (!open.value) return;
  if (root.value && !root.value.contains(e.target as Node)) open.value = false;
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false;
}

onMounted(() => {
  document.addEventListener('click', onDocClick, true);
  document.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick, true);
  document.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <span v-if="hasContent" ref="root" class="field-help">
    <button
      type="button"
      class="help-trigger"
      :aria-label="`关于「${label}」的说明`"
      :aria-expanded="open"
      @click.stop="toggle"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.3" />
        <path d="M6.1 6.2a1.9 1.9 0 1 1 2.5 1.8c-.4.15-.6.45-.6.85v.35" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
        <circle cx="8" cy="11.6" r="0.85" fill="currentColor" />
      </svg>
    </button>

    <div v-if="open" class="help-panel" role="dialog" :aria-label="`${label} 字段说明`">
      <p v-if="define" class="help-line">{{ define }}</p>
      <p v-if="path" class="help-line help-path">
        <span class="help-tag">怎么查</span>{{ path }}
      </p>
      <p v-if="caution" class="help-line help-caution">
        <span class="help-tag">注意</span>{{ caution }}
      </p>
    </div>
  </span>
</template>

<style scoped>
.field-help {
  position: relative;
  display: inline-flex;
}

.help-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  /* 视觉 24px，热区扩展到 44px，不挤压排版 */
  margin: -10px;
  padding: 10px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-3);
  transition: color 0.15s, background 0.15s;
}

.help-trigger:hover,
.help-trigger:focus-visible {
  color: var(--accent);
  background: var(--accent-soft);
  outline: none;
}

.help-panel {
  position: absolute;
  z-index: 30;
  top: calc(100% + 10px);
  /* 问号位于标签行最右侧，浮层以它为锚向左展开；
     若按中心对齐，300px 宽会冲出屏幕右缘（实测 520px 视口即溢出） */
  right: 0;
  width: min(300px, calc(100vw - 48px));
  padding: 12px 14px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: var(--shadow-md);
}

.help-line {
  font-size: var(--fs-sm);
  line-height: 1.55;
  color: var(--ink-2);
}

.help-line + .help-line {
  margin-top: 6px;
}

.help-path,
.help-caution {
  color: var(--ink-2);
}

.help-tag {
  display: inline-block;
  margin-right: 6px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--canvas);
  color: var(--ink-3);
  font-size: 11px;
  line-height: 17px;
  vertical-align: 1px;
}

.help-caution .help-tag {
  background: var(--warn-soft);
  color: var(--warn-ink);
}
</style>
