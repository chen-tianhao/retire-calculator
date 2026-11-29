<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import FormField from '../components/FormField.vue';
import ExperienceList from '../components/ExperienceList.vue';
import MonthSelect from '../components/MonthSelect.vue';
import LiveSummary from '../components/LiveSummary.vue';
import SectionCard from '../components/SectionCard.vue';
import DataStatusBadge from '../components/DataStatusBadge.vue';
import SourceNote from '../components/SourceNote.vue';
import {
  assumptionDefaults,
  canSubmit,
  categoryOptions,
  cityGroups,
  cityName,
  dataset,
  effectiveAssumptions,
  errorsByField,
  form,
  init,
  live,
  loading,
  loadError,
  resetForm,
  restored,
  saveLocal,
  staleShare,
  submitAttempted,
  submitHint,
  touch,
  tierOptions,
  warningsByField,
} from '../stores/useEstimator';

const router = useRouter();

onMounted(() => {
  if (!dataset.value) void init();
});

// 勾选「无职工参保经历」后清空职工侧，避免留下互相矛盾的数据
watch(
  () => form.noEmployeeRecord,
  (v) => {
    if (!v) return;
    form.segments = form.segments.filter((x) => x.type === 'resident');
    form.employeeBalance = '';
    form.firstInsuredYm = '';
  },
);

// 停缴后未来档位无意义，避免误读
watch(
  () => form.continuePaying,
  (v) => {
    if (v === 'stopNow') form.tier = '0.8';
  },
);

const now = new Date();
const birthMin = '1980-01';
const birthMax = `${now.getFullYear() - 16}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const asOfMax = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

function dismissRestored() {
  restored.value = false;
}

const flexLabel = computed(() => (form.retirePreference === 'late' ? '延后月数' : '提前月数'));

async function submit() {
  saveLocal();
  if (!canSubmit.value) {
    // 一次性展开全部错误，并定位到第一处，避免用户找不到哪里没填
    submitAttempted.value = true;
    await nextTick();
    const el = document.querySelector('.is-error, .msg-error');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  void router.push('/result');
}

/** 两级联动：先选省，再选市（369 市平铺一列太长，按省分流） */
const provinces = computed(() => dataset.value?.cities.provinces ?? []);
const selProvince = ref('');
const citiesOfSel = computed(() => {
  const p = provinces.value.find((x) => x.code === selProvince.value);
  return p ? p.cities : [];
});

function syncProvinceFromCity(): void {
  const prov = dataset.value?.cityProvince?.[form.cityCode];
  if (prov) selProvince.value = prov;
}
// 数据集异步加载：只盯 cityCode 会在 immediate 时拿到空 dataset，之后不再触发
watch([() => form.cityCode, dataset], syncProvinceFromCity, { immediate: true });

function onProvinceChange(): void {
  const list = citiesOfSel.value;
  if (!list.some((c) => c.code === form.cityCode)) {
    form.cityCode = list[0]?.code ?? '';
  }
}

/** 退休地对应的最新计发基数，用于在填写时就把数据口径摊开 */
const localBase = computed(() => {
  const ds = dataset.value;
  if (!ds) return null;
  const prov = ds.cityProvince[form.cityCode];
  const pb = ds.official.pension_base[prov];
  if (!pb) return null;
  // 市级覆盖优先（深圳、沈阳、大连、长春、菏泽、湖北各市）
  const over = pb.city_override?.[form.cityCode];
  if (over && over.value != null) return { year: '2025', ...over };
  const rows = Object.entries(pb.years)
    .filter(([, e]) => e.status !== 'pending')
    .sort((a, b) => b[0].localeCompare(a[0]));
  if (rows.length === 0) return null;
  const [year, entry] = rows[0];
  return { year, ...entry };
});

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function applyPreset(kind: 'conservative' | 'neutral' | 'optimistic') {
  const presets = {
    conservative: { baseGrowth: 0.005, creditRate: 0.015, residentGrowth: 0.01 },
    neutral: { baseGrowth: 0.014, creditRate: 0.027, residentGrowth: 0.02 },
    optimistic: { baseGrowth: 0.03, creditRate: 0.04, residentGrowth: 0.03 },
  } as const;
  form.assumptions = { ...presets[kind] };
}

function resetAssumptions() {
  form.assumptions = { baseGrowth: null, creditRate: null, residentGrowth: null };
}

const usingDefault = computed(
  () =>
    form.assumptions.baseGrowth == null &&
    form.assumptions.creditRate == null &&
    form.assumptions.residentGrowth == null,
);

function onFlexMonths(e: Event) {
  form.flexMonths = (e.target as HTMLInputElement).value.replace(/[^\d]/g, '');
}
</script>

<template>
  <div class="container input-page">
    <div v-if="loading" class="state-box">正在加载政策数据…</div>
    <div v-else-if="loadError" class="state-box state-error">
      <strong>数据加载失败</strong>
      <p>{{ loadError }}</p>
      <p class="hint">请刷新重试；若持续失败，说明数据文件未正确部署。</p>
    </div>

    <template v-else>
      <div v-if="restored" class="restored-note">
        <span>已恢复上次填写的内容。若不是你要的，点「清空重填」。</span>
        <button type="button" class="restored-close" aria-label="关闭提示" @click="dismissRestored">×</button>
      </div>

      <p v-if="staleShare" class="stale-note">
        此链接基于旧版政策数据生成，已按当前版本重算。结果可能与分享时略有差异。
      </p>

      <div class="live-wrap">
        <LiveSummary />
      </div>

      <div class="sections">
        <!-- 1 基本信息 -->
        <SectionCard step="1" title="基本信息" subtitle="决定退休时点与缴费门槛">
          <FormField
            label="出生年月"
            for-id="birthYm"
            required
            :errors="errorsByField.birthYm"
            :warnings="warningsByField.birthYm"
            :help="{
              define: '按身份证上的出生月份填写，精确到月。它决定你的法定退休时间与计发月数。',
              path: '电子社保卡 → 个人信息，或直接看身份证。',
              caution: '填错一个月，计发月数就会差一档。'
            }"
          >
            <MonthSelect
              id="birthYm"
              v-model="form.birthYm"
              :min="birthMin"
              :max="birthMax"
              @blur="touch('birthYm')"
            />
          </FormField>

          <FormField
            label="身份类别"
            for-id="category"
            required
            hint="不同类别的法定退休年龄与延迟节奏不同，女职工尤须区分岗位性质。"
            :help="{
              define: '女管理技术岗与原女工人岗的法定退休年龄相差 5 岁，延迟节奏也不同。',
              path: '以人事档案记载的岗位性质为准，或咨询单位人事。',
              caution: '选错类别会导致退休时间相差数年。'
            }"
          >
            <div id="category" class="segmented segmented-cat" role="radiogroup" aria-label="身份类别">
              <label
                v-for="opt in categoryOptions"
                :key="opt.value"
                class="segment"
                :class="{ active: form.category === opt.value }"
              >
                <input v-model="form.category" type="radio" :value="opt.value" class="sr-only" />
                <span class="seg-label">{{ opt.label }}</span>
                <span class="seg-hint">{{ opt.hint }}</span>
              </label>
            </div>
          </FormField>

          <FormField
            label="首次参加职工养老保险年月"
            for-id="firstInsuredYm"
            required
            :errors="errorsByField.firstInsuredYm"
            hint="用于判断是否存在视同缴费年限。无职工经历可勾选下方选项。"
            :help="{
              define: '判断是否属于「新人」：1996 年 1 月后首次参保者不存在视同缴费年限。',
              path: '电子社保卡 → 参保信息 → 最早的一条职工养老参保记录。',
              caution: '1996 年前已参加工作的，本工具不适用，会低估你的待遇。'
            }"
          >
            <MonthSelect
              id="firstInsuredYm"
              v-model="form.firstInsuredYm"
              :min="'1996-01'"
              :max="asOfMax"
              :disabled="form.noEmployeeRecord"
              @blur="touch('firstInsuredYm')"
            />
            <label class="check-line">
              <input v-model="form.noEmployeeRecord" type="checkbox" />
              <span>我从未参加过职工养老保险（只有居保）</span>
            </label>
          </FormField>

          <FormField
            label="退休地"
            for-id="cityCode"
            required
            :help="{
              define: '按退休时办理待遇领取手续的地市选择，决定计发基数。',
              path: '一般为户籍地或最后参保满 10 年的地市。',
              caution: '同一省内计发基数统一，但居保标准按市不同。'
            }"
          >
            <div class="city-pair">
              <select
                v-model="selProvince"
                class="field-select prov-select"
                aria-label="省份"
                @change="onProvinceChange"
              >
                <option v-for="p in provinces" :key="p.code" :value="p.code">{{ p.name }}</option>
              </select>
              <select id="cityCode" v-model="form.cityCode" class="field-select city-select" aria-label="城市">
                <option v-for="c in citiesOfSel" :key="c.code" :value="c.code">{{ c.name }}</option>
              </select>
            </div>

            <div v-if="localBase" class="data-note">
              <span class="data-line">
                计发基数 <strong class="num">{{ localBase.value.toLocaleString() }}</strong> 元/月
                <span class="data-year">{{ localBase.year }} 年度</span>
                <DataStatusBadge :status="localBase.status" />
              </span>
              <SourceNote :source="localBase.source" :published-at="localBase.published_at" :url="localBase.source_url" />
            </div>
          </FormField>

          <FormField
            label="退休意愿"
            for-id="retirePreference"
            required
            :help="{
              define: '法定退休为按对照表年龄退休；弹性提前最长 3 年且不得低于原法定年龄；延后最长 3 年。',
              path: '弹性延后需与单位协商一致。',
              caution: '提前退休须同时满足最低缴费年限，否则无法办理。'
            }"
          >
            <div id="retirePreference" class="segmented segmented-3" role="radiogroup" aria-label="退休意愿">
              <label class="segment" :class="{ active: form.retirePreference === 'statutory' }">
                <input v-model="form.retirePreference" type="radio" value="statutory" class="sr-only" />
                <span class="seg-label">法定</span>
              </label>
              <label class="segment" :class="{ active: form.retirePreference === 'early' }">
                <input v-model="form.retirePreference" type="radio" value="early" class="sr-only" />
                <span class="seg-label">弹性提前</span>
              </label>
              <label class="segment" :class="{ active: form.retirePreference === 'late' }">
                <input v-model="form.retirePreference" type="radio" value="late" class="sr-only" />
                <span class="seg-label">弹性延后</span>
              </label>
            </div>

            <div v-if="form.retirePreference !== 'statutory'" class="flex-row">
              <span class="flex-label">{{ flexLabel }}</span>
              <input
                :value="form.flexMonths"
                class="field-input flex-input"
                type="text"
                inputmode="numeric"
                maxlength="2"
                @input="onFlexMonths"
              />
              <span class="flex-unit">个月（1–36）</span>
            </div>
          </FormField>
        </SectionCard>

        <!-- 2 参保经历 -->
        <SectionCard
          step="2"
          title="参保经历"
          subtitle="按社保记录逐段填写，职工与居保可混排"
        >
          <ExperienceList />
        </SectionCard>

        <!-- 3 未来计划 -->
        <SectionCard step="3" title="未来计划" subtitle="决定还能缴多少年、走哪条线">
          <FormField
            label="退休前是否继续缴费"
            for-id="continuePaying"
            required
            :help="{
              define: '决定未来缴费年限与账户积累，直接影响路线判定与待遇水平。',
              path: '按你目前的实际就业与缴费打算选择。',
              caution: '选「现在停缴」会显著降低估算结果，这是真实的，不是工具保守。'
            }"
          >
            <div id="continuePaying" class="radio-list" role="radiogroup" aria-label="退休前是否继续缴费">
              <label class="radio-row" :class="{ active: form.continuePaying === 'untilRetire' }">
                <input v-model="form.continuePaying" type="radio" value="untilRetire" class="sr-only" />
                <span class="radio-dot" aria-hidden="true" />
                <span>继续缴至退休</span>
              </label>
              <label class="radio-row" :class="{ active: form.continuePaying === 'untilMinMonths' }">
                <input v-model="form.continuePaying" type="radio" value="untilMinMonths" class="sr-only" />
                <span class="radio-dot" aria-hidden="true" />
                <span>缴满最低年限即停</span>
              </label>
              <label class="radio-row" :class="{ active: form.continuePaying === 'stopNow' }">
                <input v-model="form.continuePaying" type="radio" value="stopNow" class="sr-only" />
                <span class="radio-dot" aria-hidden="true" />
                <span>现在停缴</span>
              </label>
            </div>
          </FormField>

          <FormField
            label="未来缴费档位"
            for-id="tier"
            :hint="form.continuePaying === 'stopNow' ? '已选择停缴，此项不参与计算。' : '按社平工资的倍数选择，与历史指数的填法不同。'"
            :help="{
              define: '未来每年按多少比例的社平工资缴费，决定账户新增额。',
              path: '灵活就业可在 60%–300% 之间自选；单位职工一般按实际工资。',
              caution: '这只是未来缴费档位，不能用来替代上面的历史平均指数。'
            }"
          >
            <select id="tier" v-model="form.tier" class="field-select" :disabled="form.continuePaying === 'stopNow'">
              <option v-for="t in tierOptions" :key="t.value" :value="t.value">{{ t.label }}</option>
            </select>
          </FormField>

          <FormField
            label="职工侧不足年限时是否延缴"
            for-id="extendIfShort"
            :help="{
              define: '达到法定退休年龄但不满最低缴费年限时，可延长缴费至满年限，仍按职工标准领取。',
              path: '退休前向参保地社保经办机构申请。',
              caution: '不延缴则需转入城乡居民养老保险，待遇通常明显更低。'
            }"
          >
            <div id="extendIfShort" class="segmented" role="radiogroup" aria-label="是否延缴">
              <label class="segment" :class="{ active: form.extendIfShort }">
                <input v-model="form.extendIfShort" type="radio" :value="true" class="sr-only" />
                <span class="seg-label">延缴至满年限</span>
              </label>
              <label class="segment" :class="{ active: !form.extendIfShort }">
                <input v-model="form.extendIfShort" type="radio" :value="false" class="sr-only" />
                <span class="seg-label">转入居保</span>
              </label>
            </div>
          </FormField>
        </SectionCard>

        <!-- 4 高级假设 -->
        <SectionCard step="4" title="高级假设" subtitle="不确定就别改，默认值来自近三年实际数据" :default-open="false">
          <div class="preset-row">
            <button type="button" class="btn btn-ghost preset" @click="applyPreset('conservative')">保守</button>
            <button type="button" class="btn btn-ghost preset" @click="applyPreset('neutral')">中性</button>
            <button type="button" class="btn btn-ghost preset" @click="applyPreset('optimistic')">乐观</button>
            <button type="button" class="preset-reset" :disabled="usingDefault" @click="resetAssumptions">
              恢复默认
            </button>
          </div>

          <p class="assume-note">
            默认值由近三年已公布数据实算：社平增长
            <strong>{{ pct(assumptionDefaults.baseGrowth) }}</strong>、记账利率
            <strong>{{ pct(assumptionDefaults.creditRate) }}</strong>。这两个数直接决定 20–30 年后的结果，
            建议看一下三情景再决定是否调整。
          </p>

          <div class="slider-field">
            <div class="slider-head">
              <span>计发基数年增长率</span>
              <strong class="num">{{ pct(effectiveAssumptions.baseGrowth) }}</strong>
            </div>
            <input
              :value="effectiveAssumptions.baseGrowth"
              type="range"
              min="-0.02"
              max="0.06"
              step="0.001"
              @input="form.assumptions.baseGrowth = Number(($event.target as HTMLInputElement).value)"
            />
            <div class="slider-scale"><span>-2%</span><span>6%</span></div>
          </div>

          <div class="slider-field">
            <div class="slider-head">
              <span>个人账户记账利率</span>
              <strong class="num">{{ pct(effectiveAssumptions.creditRate) }}</strong>
            </div>
            <input
              :value="effectiveAssumptions.creditRate"
              type="range"
              min="0"
              max="0.06"
              step="0.001"
              @input="form.assumptions.creditRate = Number(($event.target as HTMLInputElement).value)"
            />
            <div class="slider-scale"><span>0%</span><span>6%</span></div>
          </div>

          <div class="slider-field">
            <div class="slider-head">
              <span>居保基础养老金年增长率</span>
              <strong class="num">{{ pct(effectiveAssumptions.residentGrowth) }}</strong>
            </div>
            <input
              :value="effectiveAssumptions.residentGrowth"
              type="range"
              min="0"
              max="0.06"
              step="0.001"
              @input="form.assumptions.residentGrowth = Number(($event.target as HTMLInputElement).value)"
            />
            <div class="slider-scale"><span>0%</span><span>6%</span></div>
          </div>
        </SectionCard>
      </div>

      <div class="actions">
        <button type="button" class="btn btn-primary submit" @click="submit">
          查看估算结果
        </button>
        <button type="button" class="reset" @click="resetForm">清空重填</button>
        <p v-if="!canSubmit" class="submit-hint">{{ submitHint }}</p>
      </div>

      <p class="city-line">当前选择：{{ cityName }} · 政策数据版本 {{ dataset?.policy.policyVersion }}</p>
    </template>
  </div>
</template>

<style scoped>
.input-page {
  padding-top: var(--space-2);
}

.state-box {
  padding: 40px 0;
  text-align: center;
  color: var(--ink-2);
  font-size: var(--fs-sm);
}

.state-error strong {
  color: var(--danger-ink);
}

.state-error .hint {
  margin-top: 6px;
  color: var(--ink-3);
  font-size: var(--fs-xs);
}

.restored-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: var(--space-3);
  padding: 9px 12px;
  border: 1px solid var(--accent-line);
  border-radius: var(--radius);
  background: var(--accent-soft);
  color: var(--ink-2);
  font-size: var(--fs-sm);
  line-height: 1.5;
}

.restored-close {
  margin-left: auto;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--ink-3);
  font-size: 16px;
  line-height: 1.2;
}

.stale-note {
  margin-bottom: var(--space-3);
  padding: 10px 12px;
  border: 1px solid var(--warn-line);
  border-radius: var(--radius);
  background: var(--warn-soft);
  color: var(--warn-ink);
  font-size: var(--fs-sm);
}

.live-wrap {
  position: sticky;
  top: 58px;
  z-index: 10;
  padding: 8px 0 12px;
  background: linear-gradient(180deg, var(--canvas) 78%, rgba(245, 248, 246, 0));
}

.sections {
  display: grid;
  gap: var(--space-3);
}

/* 分段选择器 */
.segmented {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
  padding: 4px;
  background: var(--canvas);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}

.segmented-3 {
  grid-template-columns: repeat(3, 1fr);
}

/* 身份类别三项固定三列，避免第三项落单居中 */
.segmented-cat {
  grid-template-columns: repeat(3, 1fr);
}

.segmented-cat .seg-label {
  font-size: var(--fs-sm);
  line-height: 1.3;
}

.segmented-cat .segment {
  padding: 8px 2px;
}

.segment {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  min-height: 40px;
  padding: 6px 4px;
  border-radius: 7px;
  text-align: center;
  cursor: pointer;
  transition: background 0.15s, box-shadow 0.15s;
}

.segment.active {
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.seg-label {
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--ink-2);
}

.segment.active .seg-label {
  color: var(--accent);
  font-weight: 600;
}

.seg-hint {
  font-size: 10px;
  color: var(--ink-3);
}

/* 复选框 */
.check-line {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  font-size: var(--fs-sm);
  color: var(--ink-2);
  cursor: pointer;
}

.check-line input {
  width: 17px;
  height: 17px;
  accent-color: var(--accent);
}

/* 数据说明 */
.data-note {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: var(--radius);
  background: var(--canvas);
}

.data-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: var(--fs-sm);
  color: var(--ink-2);
}

.data-line strong {
  font-size: var(--fs-base);
  color: var(--ink);
}

.data-year {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

/* 弹性月数 */
.flex-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.flex-label {
  font-size: var(--fs-sm);
  color: var(--ink-2);
  white-space: nowrap;
}

.flex-input {
  width: 72px;
  min-height: 38px;
  padding: 6px 10px;
  text-align: center;
}

.flex-unit {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

/* 单选列表 */
.radio-list {
  display: grid;
  gap: 6px;
}

.radio-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  font-size: var(--fs-sm);
  color: var(--ink-2);
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}

.radio-row.active {
  border-color: var(--accent-line);
  background: var(--accent-soft);
  color: var(--ink);
  font-weight: 500;
}

.radio-dot {
  width: 15px;
  height: 15px;
  border: 1.5px solid var(--line-strong);
  border-radius: 999px;
  flex-shrink: 0;
}

.radio-row.active .radio-dot {
  border-color: var(--accent);
  border-width: 4.5px;
  background: #fff;
}

/* 假设面板 */
.preset-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  padding: 14px 0 6px;
}

.preset {
  min-height: 36px;
  padding: 6px 14px;
  font-size: var(--fs-sm);
  font-weight: 500;
}

.preset-reset {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: var(--fs-sm);
}

.preset-reset:disabled {
  color: var(--ink-3);
  cursor: default;
}

.assume-note {
  padding: 10px 12px;
  border-radius: var(--radius);
  background: var(--canvas);
  font-size: var(--fs-xs);
  line-height: 1.6;
  color: var(--ink-2);
}

.slider-field {
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}

.slider-field:last-child {
  border-bottom: 0;
}

.slider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--fs-sm);
  color: var(--ink-2);
  margin-bottom: 6px;
}

.slider-head strong {
  color: var(--accent);
  font-size: var(--fs-base);
}

.slider-field input[type='range'] {
  width: 100%;
  accent-color: var(--accent);
}

.slider-scale {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: var(--ink-3);
}

/* 操作区 */
.actions {
  margin-top: var(--space-5);
  text-align: center;
}

.submit {
  width: 100%;
  min-height: 48px;
  font-size: var(--fs-lg);
}

.submit-hint {
  margin-top: 8px;
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.reset {
  margin-top: 10px;
  border: 0;
  background: transparent;
  color: var(--ink-3);
  font-size: var(--fs-sm);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.city-line {
  margin-top: var(--space-4);
  text-align: center;
  font-size: var(--fs-xs);
  color: var(--ink-3);
}
/* 省市两级：省窄市宽，一行放下 */
.city-pair {
  display: flex;
  gap: 8px;
}

.prov-select {
  flex: 0 0 40%;
  min-width: 0;
}

.city-select {
  flex: 1;
  min-width: 0;
}
</style>
