<script setup lang="ts">
/**
 * 参保经历列表
 *
 * 为什么改成动态列表：一个人的工作经历常有四五段，混着企业职工、灵活就业、居民社保。
 * 固定「职工侧 / 居保侧」两个区块，逼用户在脑子里先做完加总，既容易算错，
 * 也没法表达「2015-2018 交居保、之后又回企业」这种来回横跳。
 *
 * 分成多段还有额外好处：平均缴费指数可以按月加权自动算出，用户不必自己算。
 */
import { computed } from 'vue';
import FormField from './FormField.vue';
import MonthSelect from './MonthSelect.vue';
import {
  addSegment,
  errorsByField,
  experienceSummary,
  form,
  removeSegment,
  segmentMonths,
  warningsByField,
} from '../stores/useEstimator';

const TYPES = [
  { value: 'enterprise', label: '企业职工', hint: '单位缴' },
  { value: 'flexEmployee', label: '灵活就业', hint: '交职工保' },
  { value: 'resident', label: '居民社保', hint: '城乡居保' },
] as const;

const now = new Date();
const maxYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

const summary = computed(() => experienceSummary.value);

function monthsText(months: number): string {
  if (months <= 0) return '待填起止年月';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m} 个月`;
  return m === 0 ? `${y} 年` : `${y} 年 ${m} 个月`;
}

function onTypeChange(id: string, type: 'enterprise' | 'flexEmployee' | 'resident') {
  const seg = form.segments.find((s) => s.id === id);
  if (!seg) return;
  seg.type = type;
  if (type === 'resident') {
    seg.avgIndex = '';
  } else if (!seg.avgIndex) {
    seg.avgIndex = '1.0';
  }
}
</script>

<template>
  <div class="exp">
    <p class="exp-intro">
      按社保记录里的参保历史逐段填写。职工与居保可以混排，用「类型」区分即可。
    </p>

    <ol class="seg-list">
      <li v-for="(seg, i) in form.segments" :key="seg.id" class="seg">
        <div class="seg-head">
          <span class="seg-no">{{ i + 1 }}</span>
          <div class="type-chips" role="radiogroup" :aria-label="`第 ${i + 1} 段的参保类型`">
            <button
              v-for="t in TYPES"
              :key="t.value"
              type="button"
              class="chip"
              :class="{ active: seg.type === t.value }"
              @click="onTypeChange(seg.id, t.value)"
            >
              {{ t.label }}
            </button>
          </div>
          <button
            v-if="form.segments.length > 1"
            type="button"
            class="seg-remove"
            :aria-label="`删除第 ${i + 1} 段`"
            @click="removeSegment(seg.id)"
          >
            ×
          </button>
        </div>

        <div class="seg-grid">
          <label class="mini-field">
            <span class="mini-label">开始年月</span>
            <MonthSelect v-model="seg.startYm" :max="maxYm" />
          </label>

          <label class="mini-field">
            <span class="mini-label">结束年月</span>
            <MonthSelect v-model="seg.endYm" :max="maxYm" :disabled="seg.endYm === ''" empty-display="至今" />
          </label>

          <label v-if="seg.type !== 'resident'" class="mini-field">
            <span class="mini-label">缴费基数</span>
            <input
              v-model="seg.avgIndex"
              class="field-input"
              type="text"
              inputmode="decimal"
              placeholder="0.6–3.0"
            />
          </label>
        </div>

        <div class="seg-foot">
          <label class="upto">
            <input
              type="checkbox"
              :checked="seg.endYm === ''"
              @change="seg.endYm = ($event.target as HTMLInputElement).checked ? '' : maxYm"
            />
            持续至今
          </label>
          <span class="seg-months num">{{ monthsText(segmentMonths(seg)) }}</span>
        </div>
      </li>
    </ol>

    <div class="exp-actions">
      <button type="button" class="btn btn-ghost add" @click="addSegment('enterprise')">+ 添加一段经历</button>
      <button type="button" class="link-add" @click="addSegment('resident')">+ 加一段居民社保</button>
    </div>

    <p v-if="errorsByField.segments" class="seg-error" role="alert">{{ errorsByField.segments[0] }}</p>

    <div class="summary">
      <div class="sum-row">
        <span class="sum-label">职工侧</span>
        <span class="sum-value num">{{ monthsText(summary.employeeMonths) }}</span>
      </div>
      <div class="sum-row">
        <span class="sum-label">居保侧</span>
        <span class="sum-value num">{{ monthsText(summary.residentMonths) }}</span>
      </div>
      <div class="sum-row sum-strong">
        <span class="sum-label">加权平均缴费指数</span>
        <span class="sum-value num">
          {{ summary.hasIndex ? summary.avgIndex.toFixed(3) : summary.employeeMonths > 0 ? '待补全' : '—' }}
        </span>
      </div>
      <p class="sum-note">
        指数按各段月数加权自动计算，不需要你自己求平均。缴费基数为社平的倍数，法定范围 0.6–3.0（即社平的 60%–300%）。
        <template v-if="!summary.hasIndex && summary.employeeMonths > 0">
          还有 {{ summary.employeeMonths - summary.indexCoveredMonths }} 个月的职工经历没填缴费基数。
        </template>
      </p>
    </div>

    <FormField
      label="职工个人账户累计储存额"
      for-id="employeeBalance"
      unit="元"
      :errors="errorsByField.employeeBalance"
      :warnings="warningsByField.employeeBalance"
      hint="查法：电子社保卡 App 或微信/支付宝小程序 →「个人权益记录单」→ 个人账户储存额。社保只给一个累计数、不按参保段拆分，所以填总额即可。"
      :help="{
        define: '职工基本养老保险个人账户里的本息合计（本金 + 利息），就是退休时除以计发月数的那个数。灵活就业缴费的 20% 中只有 8% 进这个账户。',
        path: '电子社保卡（App，或微信/支付宝小程序）→ 个人权益记录单 → 个人账户储存额；也可用掌上 12333、国家社会保险公共服务平台 si.12333.cn；各地还有自己的人社渠道（如「江苏智慧人社」「浙里办」「随申办」）。线上查不到，就带身份证到社保经办窗口打印个人权益记录单。',
        caution: '不要填这些年缴的总额，那会显著高估个人账户养老金。若记录单上是几个月前的余额，记得同步改「余额数据截止年月」。'
      }"
    >
      <input
        id="employeeBalance"
        v-model="form.employeeBalance"
        class="field-input"
        type="text"
        inputmode="numeric"
        placeholder="例如 120000"
      />
    </FormField>

    <FormField
      label="居保个人账户储存额"
      for-id="residentBalance"
      unit="元"
      :errors="errorsByField.residentBalance"
      hint="没有居民社保经历可留空。"
      :help="{
        define: '城乡居民养老保险个人账户余额，含个人缴费、集体补助与政府补贴。',
        path: '「江苏智慧人社」「浙里办」「随申办」等当地人社渠道 → 居保个人账户查询；或到乡镇（街道）社保经办机构查询。',
        caution: '与职工账户是两个独立的账户，不要合并填写。'
      }"
    >
      <input
        id="residentBalance"
        v-model="form.residentBalance"
        class="field-input"
        type="text"
        inputmode="numeric"
        placeholder="没有可留空"
      />
    </FormField>

    <FormField
      label="余额数据截止年月"
      for-id="balanceAsOfYm"
      :errors="errorsByField.balanceAsOfYm"
      hint="决定账户从哪一年开始滚存，填错会整体偏移。"
      :help="{
        define: '上面两个账户余额是哪个月的数据。',
        path: '个人权益记录单的打印月份。',
        caution: '不要填成今天，除非余额确实是本月查的。'
      }"
    >
      <MonthSelect id="balanceAsOfYm" v-model="form.balanceAsOfYm" :max="maxYm" />
    </FormField>
  </div>
</template>

<style scoped>
.exp-intro {
  padding: 14px 0 10px;
  font-size: var(--fs-sm);
  line-height: 1.65;
  color: var(--ink-2);
}

.seg-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 10px;
}

.seg {
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--canvas);
}

.seg-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.seg-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--line-strong);
  font-size: 11px;
  color: var(--ink-3);
}

.type-chips {
  display: flex;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.chip {
  flex: 1;
  min-width: 0;
  padding: 5px 4px;
  border: 1px solid var(--line-strong);
  border-radius: 7px;
  background: var(--surface);
  font-size: var(--fs-xs);
  color: var(--ink-2);
  transition: border-color 0.15s, background 0.15s, color 0.15s;
}

.chip.active {
  border-color: var(--accent);
  background: var(--accent);
  color: #fff;
  font-weight: 500;
}

.seg-remove {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-3);
  font-size: 18px;
  line-height: 1;
}

.seg-remove:hover {
  background: var(--danger-soft);
  color: var(--danger-ink);
}

.seg-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
}

.mini-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.mini-field:nth-child(3) {
  grid-column: 1 / -1;
}

.mini-label {
  font-size: 11px;
  color: var(--ink-3);
}

.mini-field .field-input {
  min-height: 38px;
  padding: 6px 9px;
  font-size: var(--fs-sm);
}

.seg-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
}

.upto {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--fs-xs);
  color: var(--ink-2);
}

.upto input {
  width: 14px;
  height: 14px;
  accent-color: var(--accent);
}

.seg-months {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.exp-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 10px;
}

.add {
  min-height: 38px;
  padding: 6px 14px;
  font-size: var(--fs-sm);
}

.link-add {
  border: 0;
  background: transparent;
  color: var(--ink-3);
  font-size: var(--fs-xs);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.seg-error {
  margin-top: 8px;
  font-size: var(--fs-sm);
  line-height: 1.5;
  color: var(--danger-ink);
}

.summary {
  margin-top: 14px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.sum-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
  font-size: var(--fs-sm);
}

.sum-label {
  color: var(--ink-3);
}

.sum-value {
  font-weight: 500;
  color: var(--ink);
}

.sum-strong {
  padding-top: 8px;
  margin-top: 4px;
  border-top: 1px dashed var(--line);
}

.sum-strong .sum-value {
  color: var(--accent);
  font-weight: 600;
}

.sum-note {
  margin-top: 8px;
  font-size: var(--fs-xs);
  line-height: 1.6;
  color: var(--ink-3);
}
</style>
