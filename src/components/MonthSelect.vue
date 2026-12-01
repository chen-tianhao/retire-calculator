<script setup lang="ts">
/**
 * 年月选择器（中文）
 *
 * 为什么不用原生 <input type="month">：它的弹层文案与格式跟随浏览器界面语言，
 * 英文 Chrome 显示 mm/yyyy、月份是英文名，页面侧无法强制中文——lang="zh-CN" 也不管用，
 * 因为该控件取的是浏览器 UI 语言。
 *
 * 这里用两个下拉框自绘，选项文案固定为「2015 年」「6 月」，
 * 任何浏览器、任何界面语言下都一致。值仍为 "YYYY-MM"，与存储格式无缝衔接。
 */
import { computed, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    /** "YYYY-MM"；空串表示未填 */
    modelValue: string;
    /** "YYYY-MM"，默认 1960-01 */
    min?: string;
    /** "YYYY-MM"，默认当月 */
    max?: string;
    disabled?: boolean;
    /** 点击 label 时聚焦的控件 */
    id?: string;
    /** 值为空且禁用时显示的静态文本（如「至今」） */
    emptyDisplay?: string;
  }>(),
  { min: '1960-01', max: '' },
);

const emit = defineEmits<{
  (e: 'update:modelValue', v: string): void;
  (e: 'blur'): void;
}>();

const now = new Date();
const MAX_DEFAULT = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

function parts(ym: string): { y: string; m: string } {
  const r = /^(\d{4})-(\d{2})$/.exec(ym ?? '');
  return r ? { y: r[1]!, m: r[2]! } : { y: '', m: '' };
}

/**
 * 年、月在组件内暂存，凑齐才回写父组件。
 *
 * 早期版本直接从 modelValue 反读两个半选状态：只选年不选月时
 * commit 会 emit('')，把 modelValue 清空，年份下拉随即被回写为空，
 * 用户「选完年月」实际什么都没存上，校验一直提示填出生年月。
 * 半选状态必须留在组件内部，不能经过父组件绕一圈。
 */
const yearSel = ref('');
const monthSel = ref('');

watch(
  () => props.modelValue,
  (v) => {
    const p = parts(v);
    yearSel.value = p.y;
    monthSel.value = p.m;
  },
  { immediate: true },
);

const minP = computed(() => parts(props.min));
const maxP = computed(() => parts(props.max || MAX_DEFAULT));

const minYear = Number(minP.value.y) || 1960;
const maxYear = Number(maxP.value.y) || now.getFullYear();

const years = computed(() => {
  const list: number[] = [];
  for (let y = maxYear; y >= minYear; y--) list.push(y);
  return list;
});

/** 某年可选的月：受 min/max 的同年月份约束 */
function monthsOf(y: string): number[] {
  const list: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    if (y === minP.value.y && mm < minP.value.m) continue;
    if (y === maxP.value.y && mm > maxP.value.m) continue;
    list.push(m);
  }
  return list;
}

const months = computed(() => monthsOf(yearSel.value || String(maxYear)));

/** 两个半选状态凑齐才回写；只有一个时不 emit，避免清掉已有值 */
function commit(): void {
  const y = yearSel.value;
  const m = monthSel.value;
  if (!y || !m) return;
  // 切年后原月份可能越界，钳到该年最近的合法月份
  const allowed = monthsOf(y);
  let mm = Number(m);
  if (!allowed.includes(mm)) {
    mm = allowed.length ? allowed[allowed.length - 1]! : 12;
    monthSel.value = String(mm).padStart(2, '0');
  }
  emit('update:modelValue', `${y}-${String(mm).padStart(2, '0')}`);
  // blur 只在完整提交后发：半选就报「请填写」会让用户以为填错了
  emit('blur');
}

function onYear(e: Event): void {
  yearSel.value = (e.target as HTMLSelectElement).value;
  commit();
}

function onMonth(e: Event): void {
  monthSel.value = (e.target as HTMLSelectElement).value;
  commit();
}
</script>

<template>
  <!-- 空且禁用（如「持续至今」）：直接显示中文，不再摆两个灰下拉 -->
  <span v-if="disabled && !modelValue && emptyDisplay" :id="id" class="month-static">{{ emptyDisplay }}</span>

  <span v-else class="month-select" :class="{ 'is-disabled': disabled }">
    <select
      :id="id"
      :value="yearSel"
      class="field-input month-part"
      :disabled="disabled"
      aria-label="年份"
      @change="onYear"
      @blur="emit('blur')"
    >
      <option value="" disabled>年</option>
      <option v-for="y in years" :key="y" :value="String(y)">{{ y }} 年</option>
    </select>
    <select
      :value="monthSel"
      class="field-input month-part"
      :disabled="disabled"
      aria-label="月份"
      @change="onMonth"
      @blur="emit('blur')"
    >
      <option value="" disabled>月</option>
      <option v-for="m in months" :key="m" :value="String(m).padStart(2, '0')">{{ m }} 月</option>
    </select>
  </span>
</template>

<style scoped>
.month-select {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.month-part {
  min-width: 0;
  flex: 1 1 0;
  padding-right: 4px;
  cursor: pointer;
}

.month-static {
  display: inline-flex;
  align-items: center;
  min-height: 38px;
  font-size: var(--fs-sm);
  color: var(--ink-2);
}

.is-disabled .month-part {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
