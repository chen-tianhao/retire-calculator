<script setup lang="ts">
/**
 * 实时反馈条
 *
 * 设计要求（8.2）：填完即显，让用户在填写过程中就知道自己在哪条线上、
 * 离门槛还差多少，而不是提交后才发现不够。
 */
import { computed } from 'vue';
import { live } from '../stores/useEstimator';

function ymText(months: number): string {
  if (months <= 0) return '0 个月';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m} 个月`;
  return m === 0 ? `${y} 年` : `${y} 年 ${m} 个月`;
}

const retireText = computed(() => {
  const l = live.value;
  if (!l) return '';
  const [y, m] = l.retireYm.split('-');
  return `${y} 年 ${Number(m)} 月`;
});

const gapText = computed(() => {
  const l = live.value;
  if (!l) return '';
  if (l.gapMonths === 0) return '已达到最低缴费年限';
  return `距 ${l.minContribYears} 年门槛还差 ${l.gapMonths} 个月`;
});

const status = computed(() => {
  const l = live.value;
  if (!l) return 'idle';
  return l.gapMonths === 0 ? 'ok' : 'short';
});
</script>

<template>
  <div class="live" :class="`live-${status}`">
    <div v-if="!live" class="live-empty">
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.3" />
        <path d="M8 4.5v4M8 11.2v.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      </svg>
      填入出生年月与缴费月数后，这里实时显示退休时点与年限缺口
    </div>

    <template v-else>
      <div class="live-top">
        <div class="fact">
          <span class="fact-label">法定退休</span>
          <strong class="fact-value num">{{ retireText }}</strong>
          <span class="fact-sub">{{ live.ageText }}</span>
        </div>
        <div class="fact">
          <span class="fact-label">届时最低缴费年限</span>
          <strong class="fact-value num">{{ live.minContribYears }} 年</strong>
          <span class="fact-sub">计发月数 {{ live.payoutMonths }}</span>
        </div>
      </div>

      <div class="bars">
        <div class="bar-row">
          <span class="bar-label">职工侧</span>
          <span class="bar-track">
            <span class="bar-fill fill-employee" :style="{ width: `${live.employeePct}%` }" />
          </span>
          <span class="bar-value num">{{ live.employeeMonths }} 个月</span>
        </div>
        <div class="bar-row">
          <span class="bar-label">居保侧</span>
          <span class="bar-track">
            <span class="bar-fill fill-resident" :style="{ width: `${live.residentPct}%` }" />
          </span>
          <span class="bar-value num">{{ live.residentMonths }} 个月</span>
        </div>
      </div>

      <p class="gap">
        <span class="gap-dot" aria-hidden="true" />
        {{ gapText }}
        <span class="gap-extra">（职工侧 {{ ymText(live.employeeMonths) }}，门槛 {{ ymText(live.minContribMonths) }}）</span>
      </p>
    </template>
  </div>
</template>

<style scoped>
.live {
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.live-ok {
  border-color: var(--accent-line);
  background: linear-gradient(180deg, var(--accent-soft), #fff 70%);
}

.live-short {
  border-color: var(--warn-line);
  background: linear-gradient(180deg, var(--warn-soft), #fff 70%);
}

.live-empty {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: var(--fs-sm);
  line-height: 1.5;
  color: var(--ink-3);
}

.live-empty svg {
  flex-shrink: 0;
  margin-top: 2px;
}

.live-top {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3);
}

.fact {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.fact-label {
  font-size: 11px;
  color: var(--ink-3);
}

.fact-value {
  font-size: var(--fs-lg);
  font-weight: 650;
  color: var(--ink);
  letter-spacing: -0.01em;
}

.fact-sub {
  font-size: 11px;
  color: var(--ink-2);
}

.bars {
  margin-top: 12px;
  display: grid;
  gap: 6px;
}

.bar-row {
  display: grid;
  grid-template-columns: 44px 1fr auto;
  align-items: center;
  gap: 8px;
}

.bar-label {
  font-size: 11px;
  color: var(--ink-3);
}

.bar-track {
  height: 7px;
  border-radius: 999px;
  background: #e9efec;
  overflow: hidden;
}

.bar-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  transition: width 0.35s ease;
}

.fill-employee {
  background: var(--accent);
}

.fill-resident {
  background: #7aa7c7;
}

.bar-value {
  font-size: 11px;
  color: var(--ink-2);
  min-width: 52px;
  text-align: right;
}

.gap {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 10px;
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--ink-2);
}

.live-ok .gap {
  color: var(--ok-ink);
}

.live-short .gap {
  color: var(--warn-ink);
}

.gap-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
  flex-shrink: 0;
  transform: translateY(-2px);
}

.gap-extra {
  font-weight: 400;
  color: var(--ink-3);
  font-size: var(--fs-xs);
}
</style>
