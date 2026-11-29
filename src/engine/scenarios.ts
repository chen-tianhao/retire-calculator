/**
 * 三情景生成
 *
 * 注意术语：这里做的是「假设敏感性」，不是「方案对比」。
 * 方案对比（多套参保安排比选）是 v1 明确不做的功能。
 */

import { SCENARIO_PRESETS } from './growth.js';
import { estimate } from './index.js';
import type { Assumptions, Dataset, UserInput } from './types.js';

export interface ScenarioRow {
  key: 'conservative' | 'neutral' | 'optimistic';
  label: string;
  assumptions: Assumptions;
  total: number | null;
  /** 相对中性情景的百分比变化 */
  relativeToNeutral: number | null;
}

export function scenarios(input: UserInput, dataset: Dataset): ScenarioRow[] {
  const keys: ScenarioRow['key'][] = ['conservative', 'neutral', 'optimistic'];
  const labels: Record<ScenarioRow['key'], string> = {
    conservative: '保守',
    neutral: '中性',
    optimistic: '乐观',
  };

  const rows = keys.map((key) => {
    const preset = SCENARIO_PRESETS[key];
    const outcome = estimate({ ...input, assumptions: preset }, dataset);
    let total: number | null = null;
    if (outcome.ok) {
      total = outcome.employee ? outcome.employee.money.total : outcome.resident?.money.mid ?? null;
    }
    return { key, label: labels[key], assumptions: preset, total, relativeToNeutral: null as number | null };
  });

  const neutral = rows.find((r) => r.key === 'neutral')?.total ?? null;
  if (neutral != null && neutral !== 0) {
    for (const row of rows) {
      row.relativeToNeutral = row.total == null ? null : row.total / neutral - 1;
    }
  }

  return rows;
}
