<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { dataset, init } from '../stores/useEstimator';

onMounted(() => {
  if (!dataset.value) void init();
});

const minTable = computed(() => {
  const rows = dataset.value?.policy.min_contrib_years.table ?? [];
  // 只列关键边界年份，中间年份按「每年 +6 个月」概括，避免表格变成流水账
  return rows.filter((r) => [2029, 2030, 2031, 2035, 2039].includes(r.year));
});

const sources = computed(() => dataset.value?.policy.sources ?? []);

const payoutRows = computed(() => {
  const t = dataset.value?.policy.payout_months.table ?? {};
  return [50, 55, 58, 60, 61, 62, 63, 65, 70]
    .filter((a) => t[String(a)] != null)
    .map((a) => ({ age: a, months: t[String(a)] }));
});
</script>

<template>
  <div class="container doc">
    <h1>政策与算法</h1>
    <p class="lede">
      这个页面说明工具背后的规则来源。所有数值都来自公开政策文件，不包含任何经验估计。
    </p>

    <section>
      <h2>1. 法定退休年龄</h2>
      <p>
        按《国务院关于渐进式延迟法定退休年龄的办法》第一条：男职工与原 55 周岁女职工每 4 个月延迟 1 个月，
        原 50 周岁女职工每 2 个月延迟 1 个月，分别延至 63 / 58 / 55 周岁。
      </p>
      <p class="note">
        引擎不写这条公式，而是使用由规则编译生成的逐月对照表（1965-01 至 2010-11 共 551 条），
        生成时以 9 个官方对照表锚点断言校验。弹性提前最长 3 年且不得低于原法定年龄，延后最长 3 年。
      </p>
    </section>

    <section>
      <h2>2. 最低缴费年限</h2>
      <p>从 2030 年 1 月 1 日起，每年提高 6 个月，2039 年达到 20 年。2025—2029 年退休仍为 15 年。</p>
      <table class="tbl">
        <thead>
          <tr><th>退休年份</th><th>最低缴费年限</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in minTable" :key="r.year">
            <td class="num">{{ r.year }}</td>
            <td class="num">{{ r.years }} 年</td>
          </tr>
        </tbody>
      </table>
      <p class="note">2031 至 2038 年之间的年份逐年递增 0.5 年，表中只列首尾与中间节点。</p>
    </section>

    <section>
      <h2>3. 个人账户计发月数</h2>
      <p>采用国家统一表（国发〔2005〕38 号附表），非整岁按相邻两档线性插值。</p>
      <table class="tbl tbl-inline">
        <thead>
          <tr><th>退休年龄</th><th>计发月数</th><th>退休年龄</th><th>计发月数</th></tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in payoutRows.filter((_, idx) => idx % 2 === 0)" :key="r.age">
            <td class="num">{{ r.age }}</td>
            <td class="num">{{ r.months }}</td>
            <td class="num">{{ payoutRows[i * 2 + 1]?.age ?? '—' }}</td>
            <td class="num">{{ payoutRows[i * 2 + 1]?.months ?? '—' }}</td>
          </tr>
        </tbody>
      </table>
      <p class="note">
        实测校准：60.33 岁对应 136.7 个月，与社保经办核定表一致。
        不满 40 周岁按 233、超过 70 周岁按 56 计算。
      </p>
    </section>

    <section>
      <h2>4. 两条待遇线</h2>
      <dl class="formula">
        <dt>职工基础养老金</dt>
        <dd>计发基数 × (1 + 平均缴费指数) ÷ 2 × 缴费年限 × 1%</dd>
        <dt>职工个人账户养老金</dt>
        <dd>退休时账户余额 ÷ 计发月数</dd>
        <dt>居保月待遇</dt>
        <dd>基础养老金标准 + 个人账户余额 ÷ 139 + 缴费年限 × 增发系数</dd>
      </dl>
      <p class="note">
        路线转移的不对称：走职工线，居保只转钱不转年限；走居保线，职工既转钱又转年限。
      </p>
    </section>

    <section>
      <h2>5. 引用文件</h2>
      <ul class="src-list">
        <li v-for="s in sources" :key="s.url">
          <a :href="s.url" target="_blank" rel="noopener noreferrer">{{ s.name }}</a>
          <span class="src-meta">{{ s.published_at }} · {{ s.used_for }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.doc {
  padding-top: var(--space-4);
  max-width: 640px;
}

h1 {
  font-size: var(--fs-xl);
  font-weight: 700;
  letter-spacing: -0.01em;
}

.lede {
  margin-top: 8px;
  font-size: var(--fs-sm);
  line-height: 1.7;
  color: var(--ink-2);
}

section {
  margin-top: var(--space-5);
  padding-top: var(--space-4);
  border-top: 1px solid var(--line);
}

h2 {
  font-size: var(--fs-base);
  font-weight: 600;
}

section p {
  margin-top: 8px;
  font-size: var(--fs-sm);
  line-height: 1.75;
  color: var(--ink-2);
}

.note {
  padding: 10px 12px;
  border-radius: var(--radius);
  background: var(--canvas);
  font-size: var(--fs-xs) !important;
  color: var(--ink-3) !important;
}

.tbl {
  width: 100%;
  margin-top: 10px;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.tbl th,
.tbl td {
  padding: 7px 10px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}

.tbl th {
  font-weight: 500;
  color: var(--ink-3);
  font-size: var(--fs-xs);
  background: var(--canvas);
}

.tbl-inline td,
.tbl-inline th {
  text-align: center;
}

.formula {
  margin: 10px 0 0;
  display: grid;
  gap: 8px;
}

.formula dt {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.formula dd {
  margin: 2px 0 0;
  padding: 8px 12px;
  border-radius: var(--radius);
  background: var(--canvas);
  font-family: var(--font-num);
  font-size: var(--fs-sm);
  color: var(--ink);
  overflow-x: auto;
}

.src-list {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 10px;
}

.src-list li {
  font-size: var(--fs-sm);
  line-height: 1.6;
}

.src-meta {
  display: block;
  font-size: var(--fs-xs);
  color: var(--ink-3);
}
</style>
