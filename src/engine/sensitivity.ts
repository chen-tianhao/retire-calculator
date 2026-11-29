/**
 * 敏感性排序
 *
 * 实现定义（设计文档 7.4）：
 *   扰动对象必须是可变量，且明确是绝对量还是相对量。
 *   "退休时计发基数"是派生量，通过缩放 C 层数据实现，不是让用户去填。
 *
 * 每个变量做正负两次扰动，全量重算，按 |Δ| 最大值降序。
 */

import { estimate, type EngineOverrides } from './index.js';
import type { Dataset, EstimateOutcome, UserInput } from './types.js';

export interface SensitivityCase {
  key: string;
  label: string;
  /** 扰动量的人话描述，如 "每 ±1%" */
  perturb: string;
  /** 正向扰动的月待遇变化 */
  deltaPlus: number;
  /** 负向扰动的月待遇变化 */
  deltaMinus: number;
  /** 排序依据：正负两个方向中绝对值更大的一个 */
  magnitude: number;
  /** 正向扰动是否真的改变了结果；false 表示该方向不可行（如已按缴至退休计） */
  plusAvailable: boolean;
  /** 负向扰动是否真的改变了结果 */
  minusAvailable: boolean;
}

export interface SensitivityReport {
  baseline: number | null;
  items: SensitivityCase[];
  /** 未参与分析的变量及原因 */
  skipped: { key: string; reason: string }[];
}

function totalOf(outcome: EstimateOutcome): number | null {
  if (!outcome.ok) return null;
  if (outcome.employee) return outcome.employee.money.total;
  if (outcome.resident) return outcome.resident.money.mid;
  return null;
}

function cloneInput(input: UserInput, mutate: (draft: UserInput) => void): UserInput {
  const draft = JSON.parse(JSON.stringify(input)) as UserInput;
  mutate(draft);
  return draft;
}

export function sensitivity(input: UserInput, dataset: Dataset, topN = 3): SensitivityReport {
  const baseline = totalOf(estimate(input, dataset));

  if (baseline == null) {
    return { baseline: null, items: [], skipped: [{ key: '*', reason: '基准估算未产出结果' }] };
  }

  const skipped: { key: string; reason: string }[] = [];

  const run = (inp: UserInput, ov?: EngineOverrides): number | null => totalOf(estimate(inp, dataset, ov));

  const cases: SensitivityCase[] = [];

  const push = (
    key: string,
    label: string,
    perturb: string,
    plus: () => number | null,
    minus: () => number | null,
  ) => {
    const up = plus();
    const down = minus();
    if (up == null && down == null) {
      skipped.push({ key, reason: '该情形下参数不影响结果' });
      return;
    }
    const deltaPlus = up == null ? 0 : up - baseline;
    const deltaMinus = down == null ? 0 : down - baseline;
    cases.push({
      key,
      label,
      perturb,
      deltaPlus,
      deltaMinus,
      magnitude: Math.max(Math.abs(deltaPlus), Math.abs(deltaMinus)),
      // 恰好为 0 说明该方向被约束卡住，不是"没有影响"
      plusAvailable: up != null && Math.abs(deltaPlus) > 1e-9,
      minusAvailable: down != null && Math.abs(deltaMinus) > 1e-9,
    });
  };

  // 1. 计发基数 ±1%（派生量，通过缩放 C 层实现）
  push(
    'pensionBase',
    '退休时计发基数',
    '每 ±1%',
    () => run(input, { baseScale: 1.01 }),
    () => run(input, { baseScale: 0.99 }),
  );

  // 2. 平均缴费指数 ±0.05
  if (input.segments.some((s) => s.avgIndex != null)) {
    push(
      'avgIndex',
      '平均缴费指数',
      '每 ±0.05',
      () => run(cloneInput(input, (d) => d.segments.forEach((s) => { if (s.avgIndex != null) s.avgIndex += 0.05; }))),
      () => run(cloneInput(input, (d) => d.segments.forEach((s) => { if (s.avgIndex != null) s.avgIndex -= 0.05; }))),
    );
  } else {
    skipped.push({ key: 'avgIndex', reason: '未填平均缴费指数' });
  }

  // 3. 未来缴费年限 ±12 个月
  push(
    'payMonths',
    '未来缴费年限',
    '每增减 1 年',
    () => run(input, { payMonthsDelta: 12 }),
    () => run(input, { payMonthsDelta: -12 }),
  );

  // 4. 记账利率 ±1 个百分点
  const cr = input.assumptions?.creditRate;
  push(
    'creditRate',
    '个人账户记账利率',
    '每 ±1 个百分点',
    () => run(cloneInput(input, (d) => { d.assumptions = { ...d.assumptions, creditRate: (cr ?? dataset.manifest.derived_defaults.credit_rate.mean ?? 0.027) + 0.01 }; })),
    () => run(cloneInput(input, (d) => { d.assumptions = { ...d.assumptions, creditRate: Math.max(0, (cr ?? dataset.manifest.derived_defaults.credit_rate.mean ?? 0.027) - 0.01) }; })),
  );

  // 5. 社平增长率 ±1 个百分点
  const bg = input.assumptions?.baseGrowth;
  push(
    'baseGrowth',
    '计发基数年增长率',
    '每 ±1 个百分点',
    () => run(cloneInput(input, (d) => { d.assumptions = { ...d.assumptions, baseGrowth: (bg ?? dataset.manifest.derived_defaults.pension_base_growth.mean ?? 0.014) + 0.01 }; })),
    () => run(cloneInput(input, (d) => { d.assumptions = { ...d.assumptions, baseGrowth: (bg ?? dataset.manifest.derived_defaults.pension_base_growth.mean ?? 0.014) - 0.01 }; })),
  );

  // 6. 居保基础标准 ±10%（仅居保路线有意义）
  const baselineOutcome = estimate(input, dataset);
  if (baselineOutcome.ok && baselineOutcome.resident) {
    push(
      'residentBase',
      '居保基础养老金标准',
      '每 ±10%',
      () => run(input, { residentBaseScale: 1.1 }),
      () => run(input, { residentBaseScale: 0.9 }),
    );
  }

  cases.sort((a, b) => b.magnitude - a.magnitude);

  return { baseline, items: cases.slice(0, topN), skipped };
}
