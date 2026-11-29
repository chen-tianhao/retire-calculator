/**
 * 三情景生成
 *
 * 关键约束：「中性」必须等于用户当前实际使用的那组假设。
 * 否则同一份输入会在主结果和三情景里出现两个不同的数，用户立刻会怀疑算错。
 * 早期实现把中性固定成 1.4%/2.7%，而默认值是实算的 1.378%/2.697%，错位就此产生。
 *
 * 注意术语：这里做的是「假设敏感性」，不是「方案对比」。
 */

import { resolveAssumptions } from './growth.js';
import { estimate } from './index.js';
import type { Assumptions, Dataset, UserInput } from './types.js';

export interface ScenarioRow {
  key: 'conservative' | 'neutral' | 'optimistic';
  label: string;
  assumptions: Assumptions;
  total: number | null;
  /** 职工路线的分项，供页面按「分项取整后相加」展示，与主结果口径一致 */
  basic: number | null;
  personal: number | null;
  /** 居保路线的区间下界 */
  low: number | null;
  /** 居保路线的区间上界 */
  high: number | null;
  /** 相对中性情景的百分比变化 */
  relativeToNeutral: number | null;
}

export function scenarios(input: UserInput, dataset: Dataset): ScenarioRow[] {
  // 中性 = 当前生效假设（用户调过就是用户值，否则是 manifest 实算值）
  const baseline = resolveAssumptions(dataset, input.assumptions);

  const presets: Record<ScenarioRow['key'], Assumptions> = {
    // 保守取「预设」与「基准」的较小者，乐观取较大者，保证单调不交叉
    conservative: {
      baseGrowth: Math.min(0.005, baseline.baseGrowth),
      creditRate: Math.min(0.015, baseline.creditRate),
      residentGrowth: Math.min(0.01, baseline.residentGrowth),
    },
    neutral: baseline,
    optimistic: {
      baseGrowth: Math.max(0.03, baseline.baseGrowth),
      creditRate: Math.max(0.04, baseline.creditRate),
      residentGrowth: Math.max(0.03, baseline.residentGrowth),
    },
  };

  const labels: Record<ScenarioRow['key'], string> = {
    conservative: '保守',
    neutral: '中性',
    optimistic: '乐观',
  };

  const rows = (['conservative', 'neutral', 'optimistic'] as const).map((key) => {
    const outcome = estimate({ ...input, assumptions: presets[key] }, dataset);
    const row: ScenarioRow = {
      key,
      label: labels[key],
      assumptions: presets[key],
      total: null,
      basic: null,
      personal: null,
      low: null,
      high: null,
      relativeToNeutral: null,
    };
    if (outcome.ok) {
      if (outcome.employee) {
        row.basic = outcome.employee.money.basic;
        row.personal = outcome.employee.money.personal;
        row.total = outcome.employee.money.total;
      } else if (outcome.resident) {
        row.low = outcome.resident.money.low;
        row.high = outcome.resident.money.high;
        row.total = outcome.resident.money.mid;
      }
    }
    return row;
  });

  const neutral = rows.find((r) => r.key === 'neutral')?.total ?? null;
  if (neutral != null && neutral !== 0) {
    for (const row of rows) {
      row.relativeToNeutral = row.total == null ? null : row.total / neutral - 1;
    }
  }

  return rows;
}
