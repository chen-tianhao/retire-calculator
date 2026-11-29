/**
 * 表单状态与派生计算
 *
 * 设计取舍：不引入 Pinia。整个应用只有一份表单状态 + 一份数据集，
 * 用模块级 reactive 即可，少一层抽象，也便于后续把状态序列化进 URL。
 */

import { computed, reactive, ref } from 'vue';
import {
  aggregate,
  formatAge,
  fromYm,
  lookupMinContribMonths,
  lookupPayoutMonths,
  nowYm,
  resolveRetirement,
  validateInput,
  type ContributionSegment,
  type Dataset,
  type PersonCategory,
  type UserInput,
} from '../engine';
import { decodeShare } from '../utils/shareUrl';
import { buildDataset } from '../engine/dataLoader';

export type RetirePreference = 'statutory' | 'early' | 'late';
export type ContinuePaying = 'untilRetire' | 'untilMinMonths' | 'stopNow';

export interface FormModel {
  birthYm: string;
  category: PersonCategory;
  firstInsuredYm: string;
  noEmployeeRecord: boolean;
  cityCode: string;
  retirePreference: RetirePreference;
  flexMonths: string;

  employeeMonths: string;
  avgIndex: string;
  employeeBalance: string;
  balanceAsOfYm: string;

  residentMonths: string;
  residentBalance: string;

  continuePaying: ContinuePaying;
  tier: string;
  extendIfShort: boolean;

  /** null 表示沿用 manifest 计算的默认值 */
  assumptions: {
    baseGrowth: number | null;
    creditRate: number | null;
    residentGrowth: number | null;
  };
}

const STORAGE_KEY = 'pension.form.v1';

function defaultForm(): FormModel {
  const now = new Date();
  const asOf = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return {
    birthYm: '',
    category: 'male',
    firstInsuredYm: '',
    noEmployeeRecord: false,
    cityCode: '320100',
    retirePreference: 'statutory',
    flexMonths: '36',

    employeeMonths: '',
    avgIndex: '',
    employeeBalance: '',
    balanceAsOfYm: asOf,

    residentMonths: '',
    residentBalance: '',

    continuePaying: 'untilRetire',
    tier: '0.8',
    extendIfShort: false,

    assumptions: { baseGrowth: null, creditRate: null, residentGrowth: null },
  };
}

export const form = reactive<FormModel>(defaultForm());

export const dataset = ref<Dataset | null>(null);
export const loading = ref(true);
export const loadError = ref('');
export const staleShare = ref(false);

const num = (v: string): number => {
  if (v === '' || v == null) return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};
const numOr = (v: string, fallback = 0): number => {
  const n = num(v);
  return Number.isFinite(n) ? n : fallback;
};

// ---------------------------------------------------------------------------
// 选项
// ---------------------------------------------------------------------------

export const cityGroups = computed(() => {
  const ds = dataset.value;
  if (!ds) return [] as { province: string; cities: { code: string; name: string }[] }[];
  return ds.cities.provinces.map((p) => ({
    province: p.name,
    cities: p.cities.map((c) => ({ code: c.code, name: c.name })),
  }));
});

/**
 * 省级计发基数视图
 *
 * official.pension_base 里除了省份，还混着 basis / caliber_note 两个元数据键。
 * 直接 Object.entries 会对字符串取 .years 而抛错，所以统一在这里过滤一次。
 */
export const provinceBases = computed(() => {
  const ds = dataset.value;
  if (!ds) return [] as { code: string; name: string; caliber: string; years: Record<string, any> }[];
  return Object.entries(ds.official.pension_base)
    .filter(([, v]) => v && typeof v === 'object' && 'years' in v)
    .map(([code, v]) => ({ code, name: v.name, caliber: v.caliber, years: v.years }));
});

export const cityName = computed(() => {
  const ds = dataset.value;
  return ds?.cityName[form.cityCode] ?? '';
});

export const categoryOptions: { value: PersonCategory; label: string; hint: string }[] = [
  { value: 'male', label: '男职工', hint: '原法定 60 岁' },
  { value: 'femaleMgmt', label: '女 · 管理技术岗', hint: '原法定 55 岁' },
  { value: 'femaleWorker', label: '女 · 工人岗', hint: '原法定 50 岁' },
];

export const tierOptions = [
  { value: '0.6', label: '60% 档（最低档）' },
  { value: '0.8', label: '80% 档' },
  { value: '1.0', label: '100% 档（社平）' },
  { value: '1.5', label: '150% 档' },
  { value: '2.0', label: '200% 档' },
  { value: '3.0', label: '300% 档（最高档）' },
];

/** 假设置信：来自 manifest，而非硬编码 */
export const assumptionDefaults = computed(() => {
  const d = dataset.value?.manifest.derived_defaults;
  return {
    baseGrowth: d?.pension_base_growth.mean ?? d?.pension_base_growth.fallback ?? 0.014,
    creditRate: d?.credit_rate.mean ?? d?.credit_rate.fallback ?? 0.027,
    residentGrowth: 0.02,
  };
});

export const effectiveAssumptions = computed(() => {
  const d = assumptionDefaults.value;
  const a = form.assumptions;
  return {
    baseGrowth: a.baseGrowth ?? d.baseGrowth,
    creditRate: a.creditRate ?? d.creditRate,
    residentGrowth: a.residentGrowth ?? d.residentGrowth,
  };
});

// ---------------------------------------------------------------------------
// 表单 → 引擎输入
// ---------------------------------------------------------------------------

export function segmentsOf(f: FormModel): ContributionSegment[] {
  const segs: ContributionSegment[] = [];
  const empMonths = Math.trunc(numOr(f.employeeMonths, 0));
  if (empMonths > 0) {
    const idx = num(f.avgIndex);
    segs.push({
      type: 'enterprise',
      months: empMonths,
      balance: numOr(f.employeeBalance, 0),
      avgIndex: Number.isFinite(idx) ? idx : undefined,
      balanceAsOfYm: f.balanceAsOfYm || undefined,
    });
  }
  const resMonths = Math.trunc(numOr(f.residentMonths, 0));
  if (resMonths > 0) {
    segs.push({ type: 'resident', months: resMonths, balance: numOr(f.residentBalance, 0) });
  }
  return segs;
}

export function toUserInput(f: FormModel = form): UserInput {
  const touched = f.assumptions && (f.assumptions.baseGrowth != null || f.assumptions.creditRate != null || f.assumptions.residentGrowth != null);
  return {
    birthYm: f.birthYm,
    category: f.category,
    cityCode: f.cityCode,
    firstInsuredYm: f.noEmployeeRecord ? null : f.firstInsuredYm || null,
    noEmployeeRecord: f.noEmployeeRecord,
    retirePreference: f.retirePreference,
    flexMonths: numOr(f.flexMonths, 36),
    segments: segmentsOf(f),
    future: {
      continuePaying: f.continuePaying,
      tier: numOr(f.tier, 0.8),
      extendIfShort: f.extendIfShort,
    },
    assumptions: touched
      ? {
          baseGrowth: f.assumptions.baseGrowth ?? undefined,
          creditRate: f.assumptions.creditRate ?? undefined,
          residentGrowth: f.assumptions.residentGrowth ?? undefined,
        }
      : undefined,
    valuationYm: fromYm(nowYm()),
  };
}

// ---------------------------------------------------------------------------
// 实时反馈
// ---------------------------------------------------------------------------

export interface LiveFeedback {
  retireYm: string;
  retireYear: number;
  ageMonths: number;
  ageText: string;
  minContribYears: number;
  minContribMonths: number;
  employeeMonths: number;
  residentMonths: number;
  payoutMonths: number;
  gapMonths: number;
  employeePct: number;
  residentPct: number;
  flexApplied: number;
}

export const live = computed<LiveFeedback | null>(() => {
  const ds = dataset.value;
  if (!ds) return null;
  if (!/^\d{4}-\d{2}$/.test(form.birthYm)) return null;

  try {
    const input = toUserInput();
    const retire = resolveRetirement(input, ds.policy);
    const min = lookupMinContribMonths(ds.policy, retire.retireYear);
    const payout = lookupPayoutMonths(ds.policy, retire.ageMonths);
    const agg = aggregate(input.segments);

    const gap = Math.max(0, min.months - agg.employee.months);
    const scale = Math.max(min.months, agg.employee.months, agg.resident.months, 1);

    return {
      retireYm: retire.retireYm,
      retireYear: retire.retireYear,
      ageMonths: retire.ageMonths,
      ageText: formatAge(retire.ageMonths),
      minContribYears: min.years,
      minContribMonths: min.months,
      employeeMonths: agg.employee.months,
      residentMonths: agg.resident.months,
      payoutMonths: payout.months,
      gapMonths: gap,
      employeePct: Math.min(100, (agg.employee.months / scale) * 100),
      residentPct: Math.min(100, (agg.resident.months / scale) * 100),
      flexApplied: retire.flexAppliedMonths,
    };
  } catch {
    return null;
  }
});

// ---------------------------------------------------------------------------
// 校验
// ---------------------------------------------------------------------------

export const validation = computed(() => {
  const ds = dataset.value;
  if (!ds) return { blocking: [], warnings: [] };
  try {
    const input = toUserInput();
    const agg = aggregate(input.segments);
    return validateInput(input, ds, nowYm(), agg);
  } catch {
    return { blocking: [], warnings: [] };
  }
});

/** 字段是否被用户触碰过（失焦）。未触碰不显示错误，避免页面一打开就一片红 */
export const touched = reactive<Record<string, boolean>>({});

/** 是否已点击过提交，用于一次性展开全部错误 */
export const submitAttempted = ref(false);

export function touch(field: string): void {
  touched[field] = true;
}

/** 只展示用户已经接触过或主动提交后暴露的问题 */
const visibleBlocking = computed(() =>
  validation.value.blocking.filter(
    (i) => submitAttempted.value || (i.field != null && touched[i.field]),
  ),
);

export const errorsByField = computed(() => {
  const map: Record<string, string[]> = {};
  for (const issue of visibleBlocking.value) {
    const key = issue.field ?? '_';
    (map[key] ??= []).push(issue.message);
  }
  return map;
});

export const warningsByField = computed(() => {
  const map: Record<string, string[]> = {};
  for (const issue of validation.value.warnings) {
    const key = issue.field ?? '_';
    (map[key] ??= []).push(issue.message);
  }
  return map;
});

export const canSubmit = computed(() => validation.value.blocking.length === 0 && live.value != null);

export const blockingCount = computed(() => validation.value.blocking.length);

/** 按钮下方的一句话说明，按缺口类型给出可执行提示 */
export const submitHint = computed(() => {
  if (canSubmit.value) return '';
  if (live.value == null) return '先填写出生年月，才能推算退休时点';
  if (blockingCount.value > 0) return `还有 ${blockingCount.value} 处需要修正`;
  return '请补全必填项';
});

// ---------------------------------------------------------------------------
// 持久化
// ---------------------------------------------------------------------------

export function saveLocal(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(form));
  } catch {
    /* 隐私模式下 localStorage 可能不可用，忽略即可 */
  }
}

export function restoreLocal(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<FormModel>;
    Object.assign(form, defaultForm(), parsed);
    return true;
  } catch {
    return false;
  }
}

export function resetForm(): void {
  Object.assign(form, defaultForm());
  saveLocal();
}

export function applyForm(input: UserInput): void {
  const next = defaultForm();
  next.birthYm = input.birthYm;
  next.category = input.category;
  next.cityCode = input.cityCode;
  next.noEmployeeRecord = input.noEmployeeRecord ?? false;
  next.firstInsuredYm = input.firstInsuredYm ?? '';
  next.retirePreference = input.retirePreference ?? 'statutory';
  next.flexMonths = String(input.flexMonths ?? 36);

  const emp = input.segments.find((s) => s.type === 'enterprise' || s.type === 'flexEmployee');
  if (emp) {
    next.employeeMonths = String(emp.months);
    next.employeeBalance = String(emp.balance);
    next.avgIndex = emp.avgIndex != null ? String(emp.avgIndex) : '';
    next.balanceAsOfYm = emp.balanceAsOfYm ?? next.balanceAsOfYm;
  }
  const res = input.segments.find((s) => s.type === 'resident');
  if (res) {
    next.residentMonths = String(res.months);
    next.residentBalance = String(res.balance);
  }

  next.continuePaying = input.future.continuePaying;
  next.tier = String(input.future.tier);
  next.extendIfShort = input.future.extendIfShort;

  if (input.assumptions) {
    next.assumptions = {
      baseGrowth: input.assumptions.baseGrowth ?? null,
      creditRate: input.assumptions.creditRate ?? null,
      residentGrowth: input.assumptions.residentGrowth ?? null,
    };
  }

  Object.assign(form, next);
}

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------

export async function init(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const [cities, policy, official, manifest] = await Promise.all(
      ['cities', 'policy', 'official', 'manifest'].map((n) =>
        fetch(`${import.meta.env.BASE_URL}data/${n}.json`).then((r) => {
          if (!r.ok) throw new Error(`${n}.json 加载失败（HTTP ${r.status}）`);
          return r.json();
        }),
      ),
    );
    dataset.value = buildDataset({ cities, policy, official, manifest });

    const fromUrl = decodeShare(location.search, dataset.value.policy.policyVersion);
    if (fromUrl.ok) {
      applyForm(fromUrl.input);
      staleShare.value = fromUrl.stale;
    } else {
      restoreLocal();
    }
  } catch (e) {
    loadError.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
}
