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
      <h2>5. 数据从哪来，什么状态</h2>
      <p>政策参数分三级，页面上每个数字都标了它属于哪一级：</p>
      <dl class="defs">
        <dt>公布值</dt>
        <dd>官方已正式发文公布，可直接引用</dd>
        <dt>预发值</dt>
        <dd>当年基数尚未公布，按上一年度值先行计算。正式值出来后社保会重算并补发差额——本工具的处理方式与此一致</dd>
        <dt>推算值</dt>
        <dd>退休年度距离已公布数据超过一年，按假设的增长率复利推得。它不是官方数据</dd>
      </dl>
      <p class="note">
        预发与推算的区别很重要：预发是"就差这一步"，通常只差 1 个百分点以内；推算是"要跑二三十年"，误差随年数放大。
        看到"推算值"三个字，就意味着结果的不确定性主要来自假设，而不是政策。
      </p>
    </section>

    <section>
      <h2>6. 那两个百分比是怎么定的</h2>
      <p>
        结果依赖两个长期假设：计发基数年增长率、个人账户记账利率。它们不由用户填写，也不由我们拍脑袋定，
        而是<b>构建时从历史数据算出</b>，写进数据清单随页面一起发布。
      </p>
      <dl class="defs">
        <dt>计发基数年增长率</dt>
        <dd>每省取最近一次"非沿用"的同比增速，再对三省等权平均 → 当前约 1.4%</dd>
        <dt>个人账户记账利率</dt>
        <dd>取最近三个自然年度的算术平均 → 当前约 2.7%</dd>
      </dl>
      <p class="note">
        为什么这么低？计发基数正处在与全口径社平并轨的过渡期，2024→2025 年三省实际增速仅 1.0%–1.5%，
        远低于 2019 年前的水平。但并轨完成后增速可能回升，所以「高级假设」里保留了 3.0% 的乐观档——
        默认值锚定近端实测，不代表我们对三十年后有把握。
      </p>
      <p class="note">
        记账利率则相反：它从 2022 年的 6.12% 一路降到 2024 年的 2.62%。若剔除最新一年只用历史均值，
        会得到 4.24%，等于拿 2022 年预测未来三十年。我们保留低置信度的最新值并标记，宁可保守。
      </p>
    </section>

    <section>
      <h2>7. 什么情况下这个结果不能用</h2>
      <p>这条比上面所有公式都重要。以下情形本工具会给出<strong>明显偏低</strong>的数字，而且不会报错：</p>
      <ul class="limits">
        <li><b>1996 年前已参加工作</b> —— 存在视同缴费年限与过渡性养老金，实测可占月待遇的 15%–20%。本工具已通过输入校验拦截这类用户，但若你误填了首次参保年月，结果不可信。</li>
        <li><b>机关事业单位参保</b> —— 规则完全不同，本工具只覆盖企业职工与城乡居民。</li>
        <li><b>有企业年金、职业年金或个人养老金</b> —— 属第二、三支柱，不计入。</li>
        <li><b>退休地不在江浙沪 25 市</b> —— 计发基数与居保标准均不适用。</li>
        <li><b>灵活就业但实际交的是居保</b> —— 若误填到职工侧，缴费年限会被高估。</li>
      </ul>
      <p class="note">
        判断标准很简单：如果你能查到"视同缴费年限"这一栏且不为 0，就不要用这个工具，直接去国家社会保险公共服务平台。
      </p>
    </section>

    <section>
      <h2>8. 引用文件</h2>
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

.limits {
  margin: 10px 0 0;
  padding-left: 18px;
}

.limits li {
  font-size: var(--fs-sm);
  line-height: 1.75;
  color: var(--ink-2);
  margin-bottom: 4px;
}

.limits li b {
  color: var(--ink);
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

.defs {
  margin: 10px 0 0;
  display: grid;
  gap: 10px;
}

.defs dt {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--ink);
}

.defs dd {
  margin: 3px 0 0;
  padding-left: 10px;
  border-left: 2px solid var(--accent-line);
  font-size: var(--fs-sm);
  line-height: 1.7;
  color: var(--ink-2);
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
