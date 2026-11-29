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
const panelStyle = ref<Record<string, string>>({});

const hasContent = computed(() => !!(props.define || props.path || props.caution));

/**
 * 浮层水平位置：以图标左缘为基准，钳制在视口内。
 * 图标紧贴字段名右侧，位置随标签长短变化——固定右对齐或居中都会在某些字段上溢出。
 */
function updatePanelStyle() {
  const el = root.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const w = Math.min(300, vw - 48);
  const absLeft = Math.min(Math.max(12, r.left), vw - w - 12);
  panelStyle.value = { width: `${w}px`, left: `${absLeft - r.left}px` };
}

function toggle() {
  open.value = !open.value;
  if (open.value) {
    updatePanelStyle();
  }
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
      <span class="help-mark" aria-hidden="true">?</span>
    </button>

    <div v-if="open" class="help-panel" :style="panelStyle" role="dialog" :aria-label="`${label} 字段说明`">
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
  flex-shrink: 0;
  /* 整体 46px 即热区；负边距把视觉占位收回 22px，不挤压排版。
     注意 box-sizing 是 border-box：不能用「22px + padding 12px」扩热区，
     padding 会把内容区挤成负数，里面的问号被压扁（实测只剩 8px 宽）。 */
  width: 46px;
  height: 46px;
  margin: -12px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-3);
  transition: color 0.15s, background 0.15s;
}

/* 问号用字形而非细线 SVG：尺寸 18px 为实测折中（15px 像小圈圈、22px 又偏大） */
.help-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  border: 1.4px solid currentColor;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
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
  /* 宽度与水平位置由 updatePanelStyle() 按视口钳制 */
  width: 300px;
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
