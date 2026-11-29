/**
 * 退休时点参数推导（技术核心）
 *
 * 两件事：
 *   1. 计发基数三态取数 —— published（当年公布）/ provisional（未公布沿用上年值预发）/ projected（按增长率推算）
 *   2. 个人账户按年滚存 —— 存量复利 + 未来缴费流入（8% 部分）
 */

import type { BaseEntry, DataStatus, Dataset, ValidationIssue } from './types.js';
import { ymYear } from './ym.js';

export interface BaseInfo {
  value: number;
  status: DataStatus;
  /** 该数值本身所属年度 */
  sourceYear: number;
  /** 从 sourceYear 推算到退休年的年数 */
  projectedYears: number;
  province: string;
  cityCode: string;
  warnings: ValidationIssue[];
}

/**
 * 取退休当年的计发基数
 *
 * 优先级：
 *   ① 市级覆盖（city_override，为未来出现市级差异预留）
 *   ② 省级当年值（published / provisional 原样返回，不做二次推算）
 *   ③ 当年缺值但上一年有值 → 沿用上年值，标记 provisional（这正是实际的经办做法）
 *   ④ 缺值超过一年 → 按增长率复利推算，标记 projected
 */
export function resolvePensionBase(
  dataset: Dataset,
  cityCode: string,
  retireYear: number,
  baseGrowth: number,
): BaseInfo {
  const warnings: ValidationIssue[] = [];
  const province = dataset.cityProvince[cityCode];

  if (!province) {
    throw new Error(`城市 ${cityCode} 未在 cities.json 中登记`);
  }

  const provinceBase = dataset.official.pension_base[province];
  if (!provinceBase) {
    throw new Error(`official.pension_base 缺少省份 ${province}`);
  }

  // ① 市级覆盖
  const override = provinceBase.city_override?.[cityCode];
  const useOverride = override && override[String(retireYear)];
  if (useOverride) {
    return {
      value: useOverride.value,
      status: useOverride.status,
      sourceYear: retireYear,
      projectedYears: 0,
      province,
      cityCode,
      warnings,
    };
  }

  const pickable = Object.entries(override ?? provinceBase.years)
    .filter(([, e]) => e.status !== 'pending' && typeof e.value === 'number' && Number.isFinite(e.value))
    .map(([y, e]) => ({ year: Number(y), entry: e as BaseEntry }))
    .sort((a, b) => a.year - b.year);

  if (pickable.length === 0) {
    throw new Error(`省份 ${province}（${cityCode}）没有任何可用的计发基数，无法估算`);
  }

  // ② 当年有值
  const exact = pickable.find((p) => p.year === retireYear);
  if (exact) {
    return {
      value: exact.entry.value,
      status: exact.entry.status,
      sourceYear: retireYear,
      projectedYears: 0,
      province,
      cityCode,
      warnings,
    };
  }

  const latest = pickable[pickable.length - 1]!;
  const gap = retireYear - latest.year;

  // ③ 仅差一年：沿用上年值预发
  if (gap === 1) {
    warnings.push({
      code: 'BASE_PROVISIONAL',
      message: `${retireYear} 年度计发基数尚未公布，按 ${latest.year} 年度值 ${latest.entry.value} 元预发，正式值公布后实际待遇会略有上浮`,
      field: 'cityCode',
    });
    return {
      value: latest.entry.value,
      status: 'provisional',
      sourceYear: latest.year,
      projectedYears: 0,
      province,
      cityCode,
      warnings,
    };
  }

  // ④ 多年缺口：按增长率推算
  if (gap > 1) {
    const value = latest.entry.value * Math.pow(1 + baseGrowth, gap);
    warnings.push({
      code: 'BASE_PROJECTED',
      message: `从 ${latest.year} 年度基数 ${latest.entry.value} 元按年增长 ${(baseGrowth * 100).toFixed(1)}% 推算 ${gap} 年至 ${retireYear} 年，结果为推算值`,
      field: 'cityCode',
    });
    return {
      value,
      status: 'projected',
      sourceYear: latest.year,
      projectedYears: gap,
      province,
      cityCode,
      warnings,
    };
  }

  // retireYear 早于最新数据年份（历史情形），直接用最新值并提示
  warnings.push({
    code: 'BASE_YEAR_BEFORE_DATA',
    message: `退休年份 ${retireYear} 早于数据年份 ${latest.year}，已直接采用 ${latest.year} 年度值`,
    field: 'cityCode',
  });
  return {
    value: latest.entry.value,
    status: 'published',
    sourceYear: latest.year,
    projectedYears: 0,
    province,
    cityCode,
    warnings,
  };
}

/** 某一年度的计发基数（用于推算未来缴费流入） */
export function baseAtYear(base: BaseInfo, baseGrowth: number, year: number): number {
  if (year <= base.sourceYear) return base.value;
  return base.value * Math.pow(1 + baseGrowth, year - base.sourceYear);
}

export interface ProjectionParams {
  startBalance: number;
  /** 余额截止年月（月序号） */
  startYm: number;
  /** 退休年月（月序号） */
  retireYm: number;
  creditRate: number;
  base: BaseInfo;
  baseGrowth: number;
  /** 未来缴费档位（相对社平的倍数）；不缴费时传 0 */
  tier: number;
  /** 未来还需缴费的月数 */
  payMonths: number;
}

export interface ProjectionResult {
  balance: number;
  paidMonths: number;
  schedule: { year: number; opening: number; interest: number; inflow: number; closing: number }[];
  warnings: ValidationIssue[];
}

/**
 * 个人账户滚存
 *
 * 按年迭代，首尾年度按实际月数折算比例计息；当年缴费按年中均匀投入、半年计息近似。
 * 记账利率为 0 时退化为简单累加，除零与 NaN 均需避免。
 */
export function projectAccount(params: ProjectionParams): ProjectionResult {
  const { startBalance, startYm, retireYm, creditRate, base, baseGrowth } = params;
  const warnings: ValidationIssue[] = [];
  const schedule: ProjectionResult['schedule'] = [];

  let balance = Math.max(0, startBalance);
  let payMonths = Math.max(0, Math.trunc(params.payMonths));
  let paidMonths = 0;

  if (startYm > retireYm) {
    warnings.push({
      code: 'BALANCE_AFTER_RETIRE',
      message: '账户余额截止年月晚于退休年月，未做滚存，请复核',
      field: 'segments',
    });
    return { balance, paidMonths: 0, schedule, warnings };
  }

  const r = Number.isFinite(creditRate) ? creditRate : 0;
  const g = Number.isFinite(baseGrowth) ? baseGrowth : 0;
  let cursor = startYm;

  while (cursor <= retireYm) {
    const year = ymYear(cursor);
    const yearStart = year * 12 + 1;
    const yearEnd = year * 12 + 12;
    const segStart = Math.max(cursor, yearStart);
    const segEnd = Math.min(retireYm, yearEnd);
    const months = segEnd - segStart + 1;
    if (months <= 0) break;

    const frac = months / 12;
    const opening = balance;

    // 存量计息（按实际跨月比例）
    const interest = r === 0 ? 0 : balance * (Math.pow(1 + r, frac) - 1);
    balance += interest;

    // 未来缴费流入：月入账 = 档位 × 当年计发基数 × 8%
    let inflow = 0;
    if (payMonths > 0 && params.tier > 0) {
      const m = Math.min(months, payMonths);
      const monthlyInflow = params.tier * baseAtYear(base, g, year) * 0.08;
      inflow = monthlyInflow * m;
      balance += r === 0 ? inflow : inflow * Math.pow(1 + r, frac / 2);
      payMonths -= m;
      paidMonths += m;
    }

    schedule.push({ year, opening, interest, inflow, closing: balance });
    cursor = segEnd + 1;
  }

  if (!Number.isFinite(balance)) {
    throw new Error('账户滚存出现非有限值，请检查记账利率与缴费档位');
  }

  return { balance: Math.max(0, balance), paidMonths, schedule, warnings };
}
