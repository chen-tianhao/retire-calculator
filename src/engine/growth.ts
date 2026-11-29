/**
 * D 层假设的默认值
 *
 * 默认值不在引擎里硬编码，而是构建期由 scripts/build-manifest.mjs 从历史数据算出，
 * 写进 manifest.json 的 derived_defaults。引擎只读，保证前后端与历史链接口径一致。
 *
 * 本模块保留同样的算法，用于：① 校准 manifest ② 数据更新后重新推算 ③ 单元测试。
 */

import type { Assumptions, Dataset, OfficialData } from './types.js';

export interface GrowthSample {
  province: string;
  from: number;
  to: number;
  growth: number;
  viaStatus: string;
}

/**
 * 取某省最近一次"非沿用"的同比增速
 *
 * 必须排除「provisional 且值等于上一年」的样本——那是"未公布、沿用上年值"，
 * 不是零增长。江苏 2026 年即属此类，若误算会得到 0%，把均值从 1.38% 拉低到 1.03%。
 */
export function latestRealGrowth(official: OfficialData, province: string): GrowthSample | null {
  const years = official.pension_base[province]?.years;
  if (!years) return null;

  const entries = Object.entries(years)
    .filter(([, e]) => e.status !== 'pending' && typeof e.value === 'number' && Number.isFinite(e.value))
    .map(([y, e]) => ({ year: Number(y), entry: e }))
    .sort((a, b) => a.year - b.year);

  for (let i = entries.length - 1; i >= 1; i--) {
    const prev = entries[i - 1]!;
    const curr = entries[i]!;
    const isCarryForward = curr.entry.status === 'provisional' && curr.entry.value === prev.entry.value;
    if (isCarryForward) continue;
    if (prev.entry.value <= 0) continue;
    return {
      province,
      from: prev.year,
      to: curr.year,
      growth: curr.entry.value / prev.entry.value - 1,
      viaStatus: curr.entry.status,
    };
  }
  return null;
}

export function meanBaseGrowth(official: OfficialData, provinces?: string[]): number | null {
  const list = provinces ?? Object.keys(official.pension_base);
  const samples = list.map((p) => latestRealGrowth(official, p)).filter((x): x is GrowthSample => x != null);
  if (samples.length === 0) return null;
  return samples.reduce((a, b) => a + b.growth, 0) / samples.length;
}

/**
 * 记账利率近 n 年均值
 *
 * 低置信度年份必须参与计算。若以"来源单一"为由剔除最新一年，
 * 均值会被历史上的高利率年份拉高（实测从 2.70% 跳到 4.24%），等于用 2022 年预测未来 30 年。
 */
export function meanCreditRate(official: OfficialData, n = 3): { mean: number | null; samples: { year: number; rate: number; confidence: string }[] } {
  const entries = Object.entries(official.credit_rate.years)
    .filter(([, e]) => typeof e.rate === 'number' && Number.isFinite(e.rate))
    .map(([y, e]) => ({ year: Number(y), rate: e.rate, confidence: e.confidence }))
    .sort((a, b) => a.year - b.year);

  const samples = entries.slice(-n);
  if (samples.length === 0) return { mean: null, samples };
  return { mean: samples.reduce((a, b) => a + b.rate, 0) / samples.length, samples };
}

/** 组装最终假设：用户覆盖 > manifest 计算值 > 兜底值 */
export function resolveAssumptions(dataset: Dataset, overrides?: Partial<Assumptions>): Assumptions {
  const d = dataset.manifest.derived_defaults;

  const baseGrowth = overrides?.baseGrowth ?? d.pension_base_growth.mean ?? d.pension_base_growth.fallback;
  const creditRate = overrides?.creditRate ?? d.credit_rate.mean ?? d.credit_rate.fallback;
  // 居保增长率尚无实测数据，暂用固定值并在结果页标注
  const residentGrowth = overrides?.residentGrowth ?? 0.02;

  return {
    baseGrowth: clampRate(baseGrowth, -0.02, 0.06),
    creditRate: clampRate(creditRate, 0, 0.06),
    residentGrowth: clampRate(residentGrowth, 0, 0.06),
  };
}

function clampRate(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}

/** 三档预设，供 scenarios 使用 */
export const SCENARIO_PRESETS: Record<'conservative' | 'neutral' | 'optimistic', Assumptions> = {
  conservative: { baseGrowth: 0.005, creditRate: 0.015, residentGrowth: 0.01 },
  neutral: { baseGrowth: 0.014, creditRate: 0.027, residentGrowth: 0.02 },
  optimistic: { baseGrowth: 0.03, creditRate: 0.04, residentGrowth: 0.03 },
};
