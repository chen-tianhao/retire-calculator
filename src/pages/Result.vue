<script setup lang="ts">
/**
 * 结果页 —— 阶段 3 为占位实现
 *
 * 只渲染标题数字与阻断原因，用于打通「填写 → 估算 → 返回修改」的闭环。
 * 七大区块（路线结论、主结果、三情景、敏感性、假设披露、官方入口、免责声明）
 * 按计划在阶段 4 完成。
 */
import { computed, onMounted } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { dataset, form, init, live, saveLocal, toUserInput } from '../stores/useEstimator';
import { estimate, formatAge, type EstimateOutcome } from '../engine';
import DataStatusBadge from '../components/DataStatusBadge.vue';

const router = useRouter();

onMounted(() => {
  if (!dataset.value) void init();
});

const outcome = computed<EstimateOutcome | null>(() => {
  const ds = dataset.value;
  if (!ds) return null;
  try {
    return estimate(toUserInput(form), ds);
  } catch (e) {
    return {
      ok: false,
      blocking: [{ code: 'ENGINE_ERROR', message: (e as Error).message }],
      warnings: [],
    };
  }
});

const fmt = (n: number) => Math.round(n).toLocaleString('zh-CN');

/**
 * 分项先取整、总额再加总。
 * 若总额单独四舍五入，会出现「4,483 + 4,440 = 8,923 但总额显示 8,922」的错位，
 * 用户会立刻怀疑算错了。
 */
const money = computed(() => {
  const o = outcome.value;
  if (!o || !o.ok) return '';
  if (o.employee) return fmt(Math.round(o.employee.money.basic) + Math.round(o.employee.money.personal));
  const mid = o.resident?.money.mid;
  return mid == null ? '' : fmt(mid);
});

const range = computed(() => {
  const o = outcome.value;
  if (!o || !o.ok || !o.resident) return '';
  return `${Math.round(o.resident.money.low).toLocaleString('zh-CN')} ~ ${Math.round(o.resident.money.high).toLocaleString('zh-CN')}`;
});

function back() {
  saveLocal();
  void router.push('/input');
}
</script>

<template>
  <div class="container result">
    <div v-if="!outcome" class="state">正在计算…</div>

    <template v-else-if="!outcome.ok">
      <section class="block">
        <h1 class="block-title">这份输入暂时无法估算</h1>
        <p class="block-sub">以下问题需要先修正，否则结果会失真。这不是系统故障。</p>
        <ul class="issues">
          <li v-for="b in outcome.blocking" :key="b.code">
            <span class="issue-code">{{ b.code }}</span>
            <span>{{ b.message }}</span>
          </li>
        </ul>
        <button type="button" class="btn btn-primary wide" @click="back">返回修改</button>
      </section>
    </template>

    <template v-else>
      <section class="hero-block">
        <p class="hero-label">
          {{ outcome.route.route === 'resident' ? '城乡居民养老金（区间）' : '城镇职工养老金' }}
          <span class="sep">·</span>
          月待遇
        </p>
        <p class="hero-number num" v-if="outcome.employee">
          <span class="cny">¥</span>{{ money }}
        </p>
        <p class="hero-number num range" v-else>
          <span class="cny">¥</span>{{ range }}
        </p>

        <div class="hero-meta">
          <span>{{ outcome.retirement.retireYm }} 退休</span>
          <span class="sep">·</span>
          <span>{{ formatAge(outcome.retirement.ageMonths) }}</span>
          <span class="sep">·</span>
          <span>{{ outcome.input.cityName }}</span>
        </div>

        <div class="hero-badge">
          <DataStatusBadge :status="outcome.provenance.pensionBase.status" />
          <span class="badge-note">
            计发基数 {{ fmt(outcome.provenance.pensionBase.value) }} 元<template
              v-if="outcome.provenance.pensionBase.projectedYears > 0"
            >（自 {{ outcome.provenance.pensionBase.sourceYear }} 年度推算）</template>
          </span>
        </div>
      </section>

      <section class="block">
        <h2 class="block-title">分区渲染待补</h2>
        <p class="block-sub">
          主结果、三情景、敏感性排序、假设披露、官方对照入口与免责声明，将在阶段 4 完成。
          当前页只用于验证计算链路。
        </p>

        <dl class="kv" v-if="outcome.employee">
          <div><dt>基础养老金</dt><dd class="num">¥ {{ fmt(outcome.employee.money.basic) }}</dd></div>
          <div><dt>个人账户养老金</dt><dd class="num">¥ {{ fmt(outcome.employee.money.personal) }}</dd></div>
          <div><dt>缴费年限</dt><dd class="num">{{ outcome.employee.months }} 个月（{{ outcome.employee.years.toFixed(2) }} 年）</dd></div>
          <div><dt>计发月数</dt><dd class="num">{{ outcome.employee.payoutMonths }}</dd></div>
          <div><dt>退休时账户余额</dt><dd class="num">¥ {{ fmt(outcome.employee.accountAtRetire) }}</dd></div>
        </dl>
        <dl class="kv" v-else-if="outcome.resident">
          <div><dt>居保基础养老金</dt><dd class="num">¥ {{ fmt(outcome.resident.base.low) }} ~ {{ fmt(outcome.resident.base.high) }}</dd></div>
          <div><dt>个人账户养老金</dt><dd class="num">¥ {{ (outcome.resident.money.low - outcome.resident.base.low).toFixed(0) }} 起</dd></div>
          <div><dt>合计年限（含职工并入）</dt><dd class="num">{{ outcome.resident.months }} 个月</dd></div>
        </dl>

        <button type="button" class="btn btn-ghost wide" @click="back">返回修改</button>
      </section>
    </template>
  </div>
</template>

<style scoped>
.result {
  padding-top: var(--space-4);
}

.state {
  padding: 60px 0;
  text-align: center;
  color: var(--ink-3);
  font-size: var(--fs-sm);
}

.hero-block {
  padding: 20px;
  border-radius: var(--radius-lg);
  background: linear-gradient(150deg, var(--accent-soft), #fff 72%);
  border: 1px solid var(--accent-line);
}

.hero-label {
  font-size: var(--fs-sm);
  color: var(--ink-2);
}

.sep {
  margin: 0 6px;
  opacity: 0.45;
}

.hero-number {
  margin-top: 6px;
  font-size: 40px;
  line-height: 1.1;
  font-weight: 700;
  letter-spacing: -0.03em;
  color: var(--ink);
}

.hero-number.range {
  font-size: 30px;
}

.cny {
  font-size: 22px;
  font-weight: 600;
  margin-right: 2px;
  color: var(--ink-2);
}

.hero-meta {
  margin-top: 8px;
  font-size: var(--fs-sm);
  color: var(--ink-2);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}

.hero-badge {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}

.badge-note {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.block {
  margin-top: var(--space-4);
  padding: 18px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
}

.block-title {
  font-size: var(--fs-lg);
  font-weight: 600;
}

.block-sub {
  margin-top: 6px;
  font-size: var(--fs-sm);
  line-height: 1.65;
  color: var(--ink-2);
}

.issues {
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 10px;
}

.issues li {
  padding: 12px;
  border-radius: var(--radius);
  background: var(--danger-soft);
  border: 1px solid var(--danger-line);
  font-size: var(--fs-sm);
  line-height: 1.6;
  color: var(--danger-ink);
}

.issue-code {
  display: block;
  font-family: var(--font-num);
  font-size: 10px;
  opacity: 0.7;
  margin-bottom: 2px;
}

.kv {
  margin: 14px 0 0;
  display: grid;
  gap: 0;
}

.kv > div {
  display: flex;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 10px 0;
  border-bottom: 1px dashed var(--line);
  font-size: var(--fs-sm);
}

.kv > div:last-child {
  border-bottom: 0;
}

.kv dt {
  color: var(--ink-3);
}

.kv dd {
  margin: 0;
  color: var(--ink);
  font-weight: 500;
}

.wide {
  width: 100%;
  margin-top: var(--space-4);
}
</style>
