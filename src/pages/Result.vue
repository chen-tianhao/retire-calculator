<script setup lang="ts">
/**
 * 结果页 —— 七大区块
 *
 * 1 路线判定结论  2 待遇构成  3 三情景  4 敏感性排序
 * 5 假设披露      6 官方对照入口  7 免责声明
 *
 * 所有数字由引擎实时计算，页面除取整外不做二次加工。
 */
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { dataset, form, init, saveLocal, staleShare, toUserInput } from '../stores/useEstimator';
import { estimate, formatAge, scenarios, sensitivity } from '../engine';
import type { EstimateOutcome, EstimateResult } from '../engine';
import DataStatusBadge from '../components/DataStatusBadge.vue';
import SourceNote from '../components/SourceNote.vue';
import TipCard from '../components/TipCard.vue';

const router = useRouter();
const showSchedule = ref(false);

onMounted(() => {
  if (!dataset.value) void init();
});

// ---------------------------------------------------------------------------
// 计算
// ---------------------------------------------------------------------------

const outcome = computed<EstimateOutcome | null>(() => {
  const ds = dataset.value;
  if (!ds) return null;
  try {
    return estimate(toUserInput(form), ds);
  } catch (e) {
    return { ok: false, blocking: [{ code: 'ENGINE_ERROR', message: (e as Error).message }], warnings: [] };
  }
});

const result = computed<EstimateResult | null>(() =>
  outcome.value && outcome.value.ok ? (outcome.value as EstimateResult) : null,
);

/**
 * 居保路线的对照：若改为延缴至满年限，职工待遇是多少
 * 对应设计文档 7.1 情形 B 的「路径 A / 路径 B」对比
 */
const alternative = computed(() => {
  const o = outcome.value;
  const ds = dataset.value;
  if (!o || !o.ok || !ds || o.route.route !== 'resident') return null;
  const base = toUserInput(form);
  if (base.segments.every((s) => s.type === 'resident')) return null;

  const alt = estimate({ ...base, future: { ...base.future, extendIfShort: true } }, ds);
  if (!alt.ok || !alt.employee) return null;
  return { total: alt.employee.money.total, extendMonths: alt.route.extendMonths };
});

const scenarioRows = computed(() => {
  const ds = dataset.value;
  if (!ds || !result.value) return [];
  return scenarios(toUserInput(form), ds);
});

const sensitivityReport = computed(() => {
  const ds = dataset.value;
  if (!ds || !result.value) return null;
  return sensitivity(toUserInput(form), ds, 3);
});

const maxSensitivity = computed(() =>
  Math.max(1, ...(sensitivityReport.value?.items ?? []).map((i) => i.magnitude)),
);

/** 情景的展示口径：职工路线按「分项取整后相加」，与主结果保持一致 */
const scenarioView = computed(() => {
  const rows = scenarioRows.value;
  const totals = rows.map((r) => {
    if (r.basic != null && r.personal != null) return Math.round(r.basic) + Math.round(r.personal);
    return r.total == null ? null : Math.round(r.total);
  });
  const neutral = totals[rows.findIndex((r) => r.key === 'neutral')] ?? null;
  return rows.map((r, i) => ({
    ...r,
    display: totals[i],
    /** 居保路线展示区间，职工路线展示单一金额 */
    rangeText:
      r.low != null && r.high != null
        ? Math.round(r.high) > Math.round(r.low)
          ? `¥ ${fmt(r.low)} ~ ${fmt(r.high)}`
          : `¥ ${fmt(r.low)}`
        : null,
    rel: neutral != null && totals[i] != null && neutral !== 0 ? totals[i]! / neutral - 1 : null,
  }));
});

const scenarioSpread = computed(() => {
  const rows = scenarioView.value;
  const low = rows[0]?.display;
  const high = rows[2]?.display;
  if (low == null || high == null || low === 0) return null;
  return high / low - 1;
});

// ---------------------------------------------------------------------------
// 格式化
// ---------------------------------------------------------------------------

const fmt = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
const pct = (v: number, digits = 1) => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(digits)}%`;
const signed = (v: number) => `${v >= 0 ? '+' : '−'}¥${fmt(Math.abs(v))}`;
/** 推演公式用三位小数：四舍五入到一位会让「1.4%」与结果对不上 */
const pct3 = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(3)}%`;

/** 分项先取整、总额相加，避免「分项之和 ≠ 总额」 */
const employeeTotal = computed(() => {
  const e = result.value?.employee;
  if (!e) return 0;
  return Math.round(e.money.basic) + Math.round(e.money.personal);
});

const headline = computed(() => {
  const r = result.value;
  if (!r) return '';
  if (r.employee) return fmt(employeeTotal.value);
  const range = residentRange.value;
  if (!range) return '';
  return range.isRange ? `${fmt(range.low)} ~ ${fmt(range.high)}` : fmt(range.low);
});

/** 居保区间：上下界相同则退化为单值，避免出现「1,513 ~ 1,513」 */
const residentRange = computed(() => {
  const r = result.value?.resident;
  if (!r) return null;
  const low = Math.round(r.money.low);
  const high = Math.round(r.money.high);
  return { low, high, isRange: high > low };
});

const isRange = computed(() => residentRange.value?.isRange === true);

/** 区间相对中值的跨度；超过 20% 说明地方差异已大到不宜给单一数（设计文档 6.2） */
const residentSpread = computed(() => {
  const r = residentRange.value;
  if (!r || !r.isRange) return null;
  const mid = (r.low + r.high) / 2;
  return mid === 0 ? null : (r.high - r.low) / mid;
});

const baseSource = computed(() => {
  const r = result.value;
  const ds = dataset.value;
  if (!r || !ds) return null;
  const p = r.provenance.pensionBase;
  return ds.official.pension_base[p.province]?.years[String(p.sourceYear)] ?? null;
});

const baseDerivation = computed(() => {
  const r = result.value;
  if (!r) return null;
  const p = r.provenance.pensionBase;
  if (p.projectedYears === 0) return null;
  const g = r.assumptions.find((a) => a.key === 'baseGrowth')?.value ?? 0;
  return {
    from: p.sourceYear,
    to: r.retirement.retireYear,
    years: p.projectedYears,
    rate: g,
    start: p.value / Math.pow(1 + g, p.projectedYears),
    end: p.value,
  };
});

const scheduleTail = computed(() => {
  const s = result.value?.accountSchedule;
  if (!s) return [];
  return showSchedule.value ? s : s.slice(-5);
});

// ---------------------------------------------------------------------------
// 操作
// ---------------------------------------------------------------------------

const copied = ref(false);
const copyFailed = ref(false);

async function copyLink() {
  const ds = dataset.value;
  if (!ds) return;
  const { encodeShare } = await import('../utils/shareUrl');
  const qs = encodeShare(toUserInput(form), ds.policy.policyVersion);
  const url = `${location.origin}/result?${qs}`;
  try {
    await navigator.clipboard.writeText(url);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2200);
  } catch {
    copyFailed.value = true;
    setTimeout(() => (copyFailed.value = false), 4000);
  }
}

function printPage() {
  window.print();
}

function back() {
  saveLocal();
  void router.push('/input');
}
</script>

<template>
  <div class="container result">
    <div v-if="!outcome" class="state">正在计算…</div>

    <!-- 无法估算 -->
    <template v-else-if="!outcome.ok">
      <section class="card">
        <h1 class="h1">这份输入暂时无法估算</h1>
        <p class="sub">以下问题需要先修正，否则结果会失真。这不是系统故障。</p>
        <ul class="issues">
          <li v-for="b in outcome.blocking" :key="b.code">
            <span class="issue-code">{{ b.code }}</span>
            <span>{{ b.message }}</span>
          </li>
        </ul>
        <div class="row-actions">
          <button type="button" class="btn btn-primary" @click="back">返回修改</button>
          <RouterLink to="/policy" class="btn btn-ghost">看看算法说明</RouterLink>
        </div>
      </section>
    </template>

    <template v-else-if="result">
      <p v-if="staleShare" class="stale no-print">
        此链接基于旧版政策数据生成，已按当前版本 {{ result.policyVersion }} 重算。
      </p>

      <!-- ===== 主结果（区块二的核心数字） ===== -->
      <section class="hero">
        <div class="hero-top">
          <span class="hero-label">{{ result.resident ? '城乡居民养老金 · 月' : '城镇职工养老金 · 月' }}</span>
          <span class="precision" :class="`p-${result.precision}`">
            {{ result.precision === 'high' ? '较可靠' : result.precision === 'medium' ? '中等' : '仅供参考' }}
          </span>
        </div>

        <p class="hero-number num"><span class="cny">¥</span>{{ headline }}</p>

        <div class="hero-meta">
          <span>{{ result.retirement.retireYm }} 退休</span>
          <span class="sep">·</span>
          <span>{{ formatAge(result.retirement.ageMonths) }}</span>
          <span class="sep">·</span>
          <span>{{ result.input.cityName }}</span>
        </div>

        <div class="hero-badge">
          <template v-if="result.employee">
            <DataStatusBadge :status="result.provenance.pensionBase.status" />
            <span class="badge-note">
              计发基数 {{ fmt(result.provenance.pensionBase.value) }} 元<template
                v-if="result.provenance.pensionBase.projectedYears > 0"
              >（自 {{ result.provenance.pensionBase.sourceYear }} 年度推算 {{ result.provenance.pensionBase.projectedYears }} 年）</template>
            </span>
          </template>
          <template v-else-if="result.resident">
            <DataStatusBadge :status="result.resident.base.status" />
            <span class="badge-note">
              居保基础养老金 {{ fmt(result.resident.base.low) }}<template
                v-if="result.resident.base.high > result.resident.base.low"
              > ~ {{ fmt(result.resident.base.high) }}</template>
              元<template v-if="result.resident.base.projectedYears > 0"
              >（自 {{ result.resident.base.sourceYear }} 年度按调整率推算）</template>
            </span>
          </template>
        </div>
      </section>

      <!-- ===== 区块一：路线判定结论 ===== -->
      <section class="card">
        <h2 class="h2"><span class="idx">1</span>路线判定</h2>

        <template v-if="result.employee">
          <p class="verdict verdict-ok">按【城镇职工基本养老保险】领取待遇</p>
          <p class="verdict-detail">
            职工侧缴费年限共 {{ result.employee.months }} 个月（{{ result.employee.years.toFixed(2) }} 年，
            其中历史 {{ result.employee.historicalMonths }} 个月、未来 {{ result.employee.futureMonths }} 个月），
            达到 {{ result.retirement.retireYear }} 年退休的最低缴费年限
            {{ result.provenance.minContrib.years }} 年（{{ result.provenance.minContrib.months }} 个月）。
          </p>
          <p v-if="result.employee.residentTransferred.balance > 0" class="verdict-detail">
            居保个人账户余额 {{ fmt(result.employee.residentTransferred.balance) }} 元将并入职工账户；
            居保缴费年限<strong>不并入</strong>。
          </p>
          <p v-if="result.route.route === 'employeeExtended'" class="verdict-detail verdict-warn">
            因职工侧不足最低年限，已按延缴 {{ result.route.extendMonths }} 个月处理，
            退休时点顺延至 {{ result.retirement.retireYm }}。
          </p>
        </template>

        <template v-else-if="result.resident">
          <p class="verdict verdict-warn">按【城乡居民基本养老保险】领取待遇</p>
          <p class="verdict-detail">
            按当前计划，职工侧到退休时共 {{ result.route.employeeMonths }} 个月，
            不足 {{ result.retirement.retireYear }} 年最低缴费年限
            {{ result.provenance.minContrib.years }} 年（{{ result.provenance.minContrib.months }} 个月）。
          </p>
          <p class="verdict-detail">
            职工缴费年限已<strong>并入</strong>居保年限（合计 {{ result.resident.months }} 个月），
            个人账户余额 {{ fmt(result.resident.employeeTransferred.balance) }} 元已转入居保账户。
          </p>

          <div v-if="alternative" class="compare">
            <div class="compare-row">
              <span class="cmp-label">路径 A · 延缴 {{ alternative.extendMonths }} 个月至满年限</span>
              <span class="cmp-value num">¥ {{ fmt(alternative.total) }} / 月</span>
            </div>
            <div class="compare-row compare-current">
              <span class="cmp-label">路径 B · 转入居保（当前）</span>
              <span class="cmp-value num">
                ¥ {{ isRange ? `${fmt(result.resident.money.low)} ~ ${fmt(result.resident.money.high)}` : fmt(result.resident.money.low) }} / 月
              </span>
            </div>
            <p class="compare-note">
              差额约
              <template v-if="isRange">
                ¥{{ fmt(alternative.total - result.resident.money.high) }} ~ ¥{{ fmt(alternative.total - result.resident.money.low) }}
              </template>
              <template v-else>¥{{ fmt(alternative.total - result.resident.money.low) }}</template>
              / 月。
              延缴能把待遇拉回职工线，代价是晚领 {{ alternative.extendMonths }} 个月。
            </p>
          </div>
          <p v-else class="verdict-detail muted">未提供职工参保信息，无对照路径。</p>
        </template>
      </section>

      <!-- ===== 区块二：待遇构成 ===== -->
      <section v-if="result.employee" class="card">
        <h2 class="h2"><span class="idx">2</span>待遇构成</h2>
        <dl class="kv">
          <div>
            <dt>基础养老金</dt>
            <dd class="num">¥ {{ fmt(result.employee.money.basic) }}</dd>
          </div>
          <div>
            <dt>个人账户养老金</dt>
            <dd class="num">¥ {{ fmt(result.employee.money.personal) }}</dd>
          </div>
          <div class="kv-total">
            <dt>合计月养老金</dt>
            <dd class="num">¥ {{ fmt(employeeTotal) }}</dd>
          </div>
        </dl>

        <table class="mini">
          <tbody>
            <tr>
              <th>计入公式的缴费年限</th>
              <td class="num">{{ result.employee.months }} 个月（{{ result.employee.years.toFixed(2) }} 年）</td>
            </tr>
            <tr>
              <th>其中历史 / 未来</th>
              <td class="num">{{ result.employee.historicalMonths }} + {{ result.employee.futureMonths }} 个月</td>
            </tr>
            <tr>
              <th>平均缴费指数</th>
              <td class="num">{{ result.employee.avgIndex.toFixed(3) }}</td>
            </tr>
            <tr>
              <th>退休时账户余额</th>
              <td class="num">¥ {{ fmt(result.employee.accountAtRetire) }}</td>
            </tr>
            <tr>
              <th>计发月数</th>
              <td class="num">
                {{ fmt1(result.employee.payoutMonths) }}
                <span v-if="result.provenance.payoutMonths.interpolated" class="tag">按非整岁插值</span>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section v-else-if="result.resident" class="card">
        <h2 class="h2"><span class="idx">2</span>待遇构成{{ isRange ? '（区间）' : '' }}</h2>
        <dl class="kv">
          <div>
            <dt>居保基础养老金</dt>
            <dd class="num">
              ¥ {{ result.resident.base.high > result.resident.base.low
                ? `${fmt(result.resident.base.low)} ~ ${fmt(result.resident.base.high)}`
                : fmt(result.resident.base.low) }}
            </dd>
          </div>
          <div>
            <dt>个人账户养老金</dt>
            <dd class="num">¥ {{ fmt(result.resident.accountAtRetire / 139) }}</dd>
          </div>
          <div v-if="result.resident.incrementApplied">
            <dt>缴费年限增发</dt>
            <dd class="num">
              ¥ {{ fmt(result.resident.money.low - result.resident.base.low - result.resident.accountAtRetire / 139) }}<template
                v-if="isRange"
              > ~ {{ fmt(result.resident.money.high - result.resident.base.high - result.resident.accountAtRetire / 139) }}</template>
            </dd>
          </div>
          <div class="kv-total">
            <dt>合计月养老金</dt>
            <dd class="num">
              ¥ {{ isRange ? `${fmt(result.resident.money.low)} ~ ${fmt(result.resident.money.high)}` : fmt(result.resident.money.low) }}
            </dd>
          </div>
        </dl>
        <p v-if="residentSpread != null && residentSpread > 0.2" class="alert-inline">
          该市基础标准区间相对跨度 {{ pct(residentSpread) }}，地方差异较大。
          本工具未取得该市实际公布值，建议拨打 12333 咨询当地具体标准后再作判断。
        </p>
        <p class="note">
          {{ result.resident.incrementApplied ? '已计入缴费年限增发。' : '当地缴费年限增发规则未公开，未计入，实际可能更高。' }}
          {{ isRange
            ? '基础标准由地方财政确定，不同区县可能上浮，故以区间呈现。'
            : '该市居保基础标准为统一值；若你所在区县另有上浮，实际会高于此数。' }}
        </p>
      </section>

      <!-- ===== 区块三：三情景 ===== -->
      <section class="card">
        <h2 class="h2"><span class="idx">3</span>三情景对比</h2>
        <p class="sub">同一份输入，只改增长速度假设。这是假设敏感性推演，不是参保方案比选。</p>

        <table class="scenarios">
          <thead>
            <tr>
              <th>情景</th>
              <th>假设</th>
              <th class="ta-r">月待遇</th>
              <th class="ta-r">相对中性</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in scenarioView" :key="row.key" :class="{ 'is-neutral': row.key === 'neutral' }">
              <th>{{ row.label }}</th>
              <td class="num scenario-assume">
                社平 {{ pct(row.assumptions.baseGrowth) }}<br />记账 {{ pct(row.assumptions.creditRate) }}
              </td>
              <td class="num ta-r">
                {{ row.rangeText ?? (row.display == null ? '—' : `¥ ${fmt(row.display)}`) }}
              </td>
              <td class="num ta-r rel">
                {{ row.rel == null ? '—' : row.key === 'neutral' ? '基准' : pct(row.rel) }}
              </td>
            </tr>
          </tbody>
        </table>

        <p v-if="isRange" class="note">
          居保路线按区间中值计算相对变化，表中金额列出区间，便于看到地方标准差异。
        </p>
        <p v-if="scenarioSpread != null" class="note">
          保守到乐观的跨度 {{ pct(scenarioSpread) }}。若这个跨度让你难以下判断，
          真正该确认的是长期增速假设，而不是换一份输入重填。
        </p>
      </section>

      <!-- ===== 区块四：敏感性排序 ===== -->
      <section v-if="sensitivityReport && sensitivityReport.items.length" class="card">
        <h2 class="h2"><span class="idx">4</span>哪个假设最要命</h2>
        <p class="sub">对每个变量单独扰动，全量重算后按影响绝对值排序。</p>

        <ol class="sens-list">
          <li v-for="item in sensitivityReport.items" :key="item.key">
            <div class="sens-head">
              <span class="sens-label">{{ item.label }}</span>
              <span class="sens-perturb">{{ item.perturb }}</span>
            </div>
            <div class="sens-bar">
              <span class="sens-fill" :style="{ width: `${(item.magnitude / maxSensitivity) * 100}%` }" />
            </div>
            <div class="sens-delta num">
              <template v-if="item.plusAvailable && item.minusAvailable">
                <span>{{ signed(item.deltaPlus) }}</span>
                <span class="sens-slash">/</span>
                <span>{{ signed(item.deltaMinus) }}</span>
              </template>
              <template v-else-if="item.minusAvailable">
                <span>{{ signed(item.deltaMinus) }}</span>
                <span class="sens-na">（已按缴至退休计，无法再多缴）</span>
              </template>
              <template v-else-if="item.plusAvailable">
                <span>{{ signed(item.deltaPlus) }}</span>
              </template>
            </div>
          </li>
        </ol>

        <p class="note">
          距退休越远，增长速度的影响越盖过基数本身。盯住当年公布的基数，不如想清楚长期增速取多少。
        </p>
      </section>

      <!-- ===== 区块五：假设披露 ===== -->
      <section class="card">
        <h2 class="h2"><span class="idx">5</span>本次估算用的假设</h2>

        <table class="mini">
          <tbody>
            <tr v-for="a in result.assumptions" :key="a.key">
              <th>{{ a.label }}</th>
              <td class="num">
                {{ pct(a.value, 1) }}
                <span class="tag" :class="{ 'tag-user': a.origin === 'user' }">
                  {{ a.origin === 'user' ? '你调整的' : '系统默认' }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>

        <div v-if="baseDerivation" class="derivation">
          <p class="derivation-title">计发基数推演</p>
          <p class="derivation-formula num">
            {{ fmt(baseDerivation.start) }} × (1 + {{ pct3(baseDerivation.rate) }})<sup>{{ baseDerivation.years }}</sup>
            = {{ fmt(baseDerivation.end) }}
          </p>
          <p class="derivation-note">
            以 {{ baseDerivation.from }} 年度值起算，推至 {{ baseDerivation.to }} 年。
            若正式值公布后与此不同，实际待遇会相应变化。
          </p>
        </div>

        <SourceNote
          v-if="baseSource"
          :source="baseSource.source"
          :published-at="baseSource.published_at"
          :url="baseSource.source_url"
        />

        <div v-if="result.accountSchedule && result.accountSchedule.length" class="schedule">
          <button
            type="button"
            class="schedule-toggle"
            :aria-expanded="showSchedule"
            @click="showSchedule = !showSchedule"
          >
            {{ showSchedule ? '收起' : '展开' }}个人账户逐年滚存明细
            <span class="schedule-count">（{{ result.accountSchedule.length }} 个年度）</span>
          </button>

          <div class="table-scroll">
          <table class="sched-table">
            <thead>
              <tr>
                <th>年度</th>
                <th class="ta-r">年初</th>
                <th class="ta-r">利息</th>
                <th class="ta-r">缴费</th>
                <th class="ta-r">年末</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in scheduleTail" :key="row.year">
                <td class="num">{{ row.year }}</td>
                <td class="num ta-r">{{ fmt(row.opening) }}</td>
                <td class="num ta-r">{{ fmt(row.interest) }}</td>
                <td class="num ta-r">{{ fmt(row.inflow) }}</td>
                <td class="num ta-r">{{ fmt(row.closing) }}</td>
              </tr>
            </tbody>
          </table>
          </div>
        </div>

        <p class="note">
          政策数据版本 {{ result.policyVersion }}。
          {{ result.provenance.pensionBase.status === 'published' ? '计发基数为官方公布值。' : result.provenance.pensionBase.status === 'provisional' ? '计发基数为预发值，正式公布后会重算。' : '计发基数为推算值，非官方数据。' }}
          {{ result.provenance.creditRate.status === 'assumed' ? ' 记账利率为假设值。' : '' }}
        </p>
      </section>

      <!-- ===== 提示与告警 ===== -->
      <section v-if="result.warnings.length" class="card card-warn">
        <h2 class="h2"><span class="idx">!</span>需要留意</h2>
        <ul class="warn-list">
          <li v-for="w in result.warnings" :key="w.code">{{ w.message }}</li>
        </ul>
      </section>

      <!-- ===== 区块六：官方对照入口 ===== -->
      <section class="card">
        <h2 class="h2"><span class="idx">6</span>用官方口径再核一遍</h2>
        <p class="sub">本工具是第三方估算，与社保经办机构无关。以下渠道可以交叉验证。</p>
        <ul class="links">
          <li>
            <a href="https://si.12333.gov.cn" target="_blank" rel="noopener noreferrer">国家社会保险公共服务平台</a>
            <span>养老保险 → 待遇测算，官方口径</span>
          </li>
          <li>
            <span class="link-plain">12333 热线</span>
            <span>咨询当地计发基数、居保基础标准与年限增发规则</span>
          </li>
          <li>
            <span class="link-plain">电子社保卡</span>
            <span>核对缴费月数与个人账户余额是否填写准确</span>
          </li>
        </ul>
      </section>

      <!-- ===== 区块七：免责声明 ===== -->
      <section class="card disclaimer">
        <h2 class="h2"><span class="idx">7</span>免责声明</h2>
        <p>
          本结果为基于公开政策的估算，不构成任何参保或投资建议。
          估算未包含视同缴费年限与过渡性养老金，实际待遇以退休时参保地社会保险经办机构核定为准。
        </p>
      </section>

      <!-- 操作 -->
      <div class="row-actions no-print">
        <button type="button" class="btn btn-primary grow" @click="back">修改输入</button>
        <button type="button" class="btn btn-ghost grow" @click="copyLink">
          {{ copied ? '链接已复制' : '复制分享链接' }}
        </button>
        <button type="button" class="btn btn-ghost grow" @click="printPage">打印 / 存 PDF</button>
      </div>
      <p v-if="copied" class="copy-note no-print">
        链接包含你的出生年月与账户余额，虽无法据此识别个人，仍建议只发给可信任的人。
      </p>
      <p v-if="copyFailed" class="copy-fail no-print">浏览器不允许写剪贴板，请从地址栏复制当前链接。</p>

      <TipCard />
    </template>
  </div>
</template>

<style scoped>
.result {
  padding-top: var(--space-2);
}

.state {
  padding: 60px 0;
  text-align: center;
  color: var(--ink-3);
  font-size: var(--fs-sm);
}

.stale {
  margin-bottom: var(--space-3);
  padding: 10px 12px;
  border: 1px solid var(--warn-line);
  border-radius: var(--radius);
  background: var(--warn-soft);
  color: var(--warn-ink);
  font-size: var(--fs-sm);
}

/* ---------- Hero ---------- */
.hero {
  padding: 20px;
  border-radius: var(--radius-lg);
  background: linear-gradient(152deg, #e9f5f1, #fff 70%);
  border: 1px solid var(--accent-line);
}

.hero-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.hero-label {
  font-size: var(--fs-sm);
  color: var(--ink-2);
}

.precision {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}

.p-high {
  background: var(--ok-soft);
  color: var(--ok-ink);
}

.p-medium {
  background: var(--warn-soft);
  color: var(--warn-ink);
}

.p-low {
  background: var(--danger-soft);
  color: var(--danger-ink);
}

.hero-number {
  margin-top: 8px;
  font-size: 42px;
  line-height: 1.12;
  font-weight: 700;
  letter-spacing: -0.035em;
  color: var(--ink);
  word-break: break-word;
}

.cny {
  margin-right: 2px;
  font-size: 22px;
  font-weight: 600;
  color: var(--ink-2);
}

.hero-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 8px;
  font-size: var(--fs-sm);
  color: var(--ink-2);
}

.sep {
  margin: 0 6px;
  opacity: 0.45;
}

.hero-badge {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.badge-note {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

/* ---------- 卡片骨架 ---------- */
.card {
  margin-top: var(--space-4);
  padding: 18px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
}

.card-warn {
  border-color: var(--warn-line);
  background: var(--warn-soft);
}

.h1 {
  font-size: var(--fs-lg);
  font-weight: 600;
}

.h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-lg);
  font-weight: 600;
  letter-spacing: -0.01em;
}

.idx {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 21px;
  height: 21px;
  flex-shrink: 0;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
}

.sub {
  margin-top: 6px;
  font-size: var(--fs-sm);
  line-height: 1.65;
  color: var(--ink-2);
}

.alert-inline {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--warn-line);
  border-radius: var(--radius);
  background: var(--warn-soft);
  font-size: var(--fs-xs);
  line-height: 1.7;
  color: var(--warn-ink);
}

.note {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: var(--radius);
  background: var(--canvas);
  font-size: var(--fs-xs);
  line-height: 1.7;
  color: var(--ink-3);
}

.muted {
  color: var(--ink-3);
}

/* ---------- 路线结论 ---------- */
.verdict {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: var(--radius);
  font-size: var(--fs-base);
  font-weight: 600;
  line-height: 1.5;
}

.verdict-ok {
  background: var(--ok-soft);
  color: var(--ok-ink);
}

.verdict-warn {
  margin-top: 10px;
  background: var(--warn-soft);
  color: var(--warn-ink);
}

.verdict-detail {
  margin-top: 10px;
  font-size: var(--fs-sm);
  line-height: 1.7;
  color: var(--ink-2);
}

.compare {
  margin-top: 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  overflow: hidden;
}

.compare-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 11px 14px;
  font-size: var(--fs-sm);
  border-bottom: 1px solid var(--line);
}

.compare-row:last-of-type {
  border-bottom: 0;
}

.compare-current {
  background: var(--accent-soft);
  font-weight: 500;
}

.cmp-label {
  color: var(--ink-2);
}

.cmp-value {
  font-weight: 600;
  white-space: nowrap;
}

.compare-note {
  padding: 10px 14px;
  background: var(--canvas);
  font-size: var(--fs-xs);
  line-height: 1.65;
  color: var(--ink-3);
}

/* ---------- 明细表 ---------- */
.kv {
  margin: 14px 0 0;
}

.kv > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 11px 0;
  border-bottom: 1px dashed var(--line);
  font-size: var(--fs-sm);
}

.kv dt {
  color: var(--ink-2);
}

.kv dd {
  margin: 0;
  font-weight: 600;
  font-size: var(--fs-base);
}

.kv-total {
  border-bottom: 0 !important;
  border-top: 1.5px solid var(--ink);
  margin-top: 2px;
  padding-top: 12px !important;
}

.kv-total dd {
  font-size: var(--fs-lg);
  color: var(--accent);
}

.mini {
  width: 100%;
  margin-top: 14px;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.mini th,
.mini td {
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
  text-align: left;
  font-weight: 400;
}

.mini th {
  color: var(--ink-3);
  font-size: var(--fs-xs);
  width: 46%;
}

.mini td {
  color: var(--ink);
  font-weight: 500;
}

.mini tr:last-child th,
.mini tr:last-child td {
  border-bottom: 0;
}

.tag {
  display: inline-block;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--canvas);
  color: var(--ink-3);
  font-size: 10px;
  line-height: 17px;
  vertical-align: 1px;
}

.tag-user {
  background: var(--accent-soft);
  color: var(--accent);
}

/* ---------- 情景表 ---------- */
.scenarios {
  width: 100%;
  margin-top: 12px;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.scenarios th,
.scenarios td {
  padding: 10px 6px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  font-weight: 400;
}

.scenarios thead th {
  font-size: var(--fs-xs);
  color: var(--ink-3);
  font-weight: 500;
  background: var(--canvas);
  padding: 7px 6px;
}

.scenarios tbody th {
  font-weight: 500;
  color: var(--ink);
  white-space: nowrap;
}

.scenarios tbody tr.is-neutral {
  background: var(--accent-soft);
}

.scenarios tbody tr.is-neutral th {
  font-weight: 600;
  color: var(--accent);
}

.scenario-assume {
  font-size: var(--fs-xs);
  line-height: 1.45;
  color: var(--ink-3);
}

.ta-r {
  text-align: right;
}

/* 情景与敏感性的增减不做红绿着色：
   这里展示的是假设推演，不是收益好坏。着色会让人把"乐观假设"误读成"好消息"。 */
.rel {
  color: var(--ink-2);
}

/* ---------- 敏感性 ---------- */
.sens-list {
  margin: 14px 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 14px;
}

.sens-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--fs-sm);
}

.sens-label {
  font-weight: 500;
  color: var(--ink);
}

.sens-perturb {
  font-size: var(--fs-xs);
  color: var(--ink-3);
  white-space: nowrap;
}

.sens-bar {
  height: 6px;
  margin-top: 6px;
  border-radius: 999px;
  background: #edf2ef;
  overflow: hidden;
}

.sens-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--accent), #4fa89c);
}

.sens-delta {
  margin-top: 4px;
  display: flex;
  gap: 6px;
  font-size: var(--fs-xs);
}

.sens-slash {
  color: var(--ink-3);
}

.sens-na {
  color: var(--ink-3);
  font-size: 11px;
}

/* ---------- 假设与明细 ---------- */
.derivation {
  margin-top: 14px;
  padding: 12px;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius);
  background: var(--canvas);
}

.derivation-title {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.derivation-formula {
  margin-top: 6px;
  font-size: var(--fs-base);
  font-weight: 600;
  color: var(--ink);
  word-break: break-all;
}

.derivation-formula sup {
  font-size: 11px;
  color: var(--accent);
}

.derivation-note {
  margin-top: 6px;
  font-size: var(--fs-xs);
  line-height: 1.6;
  color: var(--ink-3);
}

.schedule {
  margin-top: 14px;
}

.schedule-toggle {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: var(--fs-sm);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.schedule-count {
  color: var(--ink-3);
  text-decoration: none;
}

.table-scroll {
  margin-top: 10px;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

.sched-table {
  width: 100%;
  min-width: 320px;
  margin-top: 10px;
  border-collapse: collapse;
  font-size: var(--fs-xs);
}

.sched-table th,
.sched-table td {
  padding: 6px 4px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  font-weight: 400;
  white-space: nowrap;
}

.sched-table thead th {
  color: var(--ink-3);
  background: var(--canvas);
}

/* ---------- 其他 ---------- */
.warn-list {
  margin: 10px 0 0;
  padding-left: 18px;
}

.warn-list li {
  font-size: var(--fs-sm);
  line-height: 1.7;
  color: var(--warn-ink);
}

.links {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 10px;
}

.links li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--fs-sm);
}

.links span {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.link-plain {
  font-weight: 500;
  color: var(--ink-2);
}

.disclaimer p {
  margin-top: 10px;
  font-size: var(--fs-xs);
  line-height: 1.75;
  color: var(--ink-3);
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

.row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: var(--space-4);
}

.grow {
  flex: 1 1 140px;
  font-size: var(--fs-sm);
}

.copy-note {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: var(--radius);
  background: var(--canvas);
  font-size: var(--fs-xs);
  line-height: 1.6;
  color: var(--ink-3);
}

.copy-fail {
  margin-top: 8px;
  font-size: var(--fs-xs);
  color: var(--danger-ink);
}

/* ---------- 打印 ---------- */
@media print {
  .no-print {
    display: none !important;
  }

  .card,
  .hero {
    break-inside: avoid;
    box-shadow: none;
    border-color: #ccc;
  }

  .hero {
    background: #fff;
  }

  .hero-number {
    font-size: 32px;
  }
}
</style>
