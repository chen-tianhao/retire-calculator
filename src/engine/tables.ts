/**
 * 政策查表
 *
 * 三条原则：
 *  1. 引擎只查表，不做政策推导；表由 scripts/build-policy.mjs 从官方规则编译生成
 *  2. 查表失败必须显式报错，不允许静默返回 0 或默认值
 *  3. 计发月数插值保留 1 位小数，与社保经办口径一致
 */

import type { PersonCategory, PolicyData, RetirementRow } from './types.js';
import { toYm } from './ym.js';

/** 按出生年月与身份类别查退休年龄（月）；超出表范围时向两端钳制并回报 */
export function lookupRetirementAge(
  policy: PolicyData,
  birthYm: string,
  category: PersonCategory,
): { ageMonths: number; clamped: boolean; row: RetirementRow } {
  const table = policy.retirement.table;
  if (table.length === 0) throw new Error('retirement.table 为空');

  const target = toYm(birthYm);
  const first = table[0]!;
  const last = table[table.length - 1]!;

  if (target < toYm(first.birth)) {
    return { ageMonths: first[category], clamped: true, row: first };
  }
  if (target > toYm(last.birth)) {
    return { ageMonths: last[category], clamped: true, row: last };
  }

  const idx = target - toYm(first.birth);
  const row = table[idx];
  if (!row) throw new Error(`retirement.table 缺少出生年月 ${birthYm}`);
  const ageMonths = row[category];
  if (typeof ageMonths !== 'number' || !Number.isFinite(ageMonths)) {
    throw new Error(`retirement.table 在 ${birthYm} 缺少 ${category} 的退休年龄`);
  }
  return { ageMonths, clamped: false, row };
}

/**
 * 计发月数查表，非整岁线性插值
 * 边界：不满 40 周岁按 40 岁标准，超过 70 周岁按 70 岁标准
 */
export function lookupPayoutMonths(
  policy: PolicyData,
  ageMonths: number,
): { months: number; interpolated: boolean } {
  if (!Number.isFinite(ageMonths) || ageMonths <= 0) {
    throw new Error(`非法退休年龄（月）：${ageMonths}`);
  }
  const ageYears = ageMonths / 12;
  const table = policy.payout_months.table;

  if (ageYears <= 40) return { months: policy.payout_months.clamp_below_40, interpolated: false };
  if (ageYears >= 70) return { months: policy.payout_months.clamp_above_70, interpolated: false };

  const lo = Math.floor(ageYears);
  const hi = lo + 1;
  const loVal = table[String(lo)];
  const hiVal = table[String(hi)];
  if (loVal === undefined || hiVal === undefined) {
    throw new Error(`计发月数表缺少 ${lo} 或 ${hi} 岁档位`);
  }

  const frac = ageYears - lo;
  if (frac === 0) return { months: loVal, interpolated: false };

  const value = loVal + (hiVal - loVal) * frac;
  return { months: Math.round(value * 10) / 10, interpolated: true };
}

/** 按退休年份查最低缴费年限（月） */
export function lookupMinContribMonths(
  policy: PolicyData,
  year: number,
): { months: number; years: number; sourceYear: number } {
  const table = policy.min_contrib_years.table;
  if (table.length === 0) throw new Error('min_contrib_years.table 为空');

  const exact = table.find((r) => r.year === year);
  if (exact) return { months: exact.months, years: exact.years, sourceYear: exact.year };

  const sorted = [...table].sort((a, b) => a.year - b.year);
  const firstRow = sorted[0]!;
  const lastRow = sorted[sorted.length - 1]!;
  if (year < firstRow.year) {
    return { months: firstRow.months, years: firstRow.years, sourceYear: firstRow.year };
  }
  return { months: lastRow.months, years: lastRow.years, sourceYear: lastRow.year };
}

/** 居保个人账户计发月数，固定 139 */
export function residentPayoutMonths(policy: PolicyData): number {
  return policy.resident.payout_months;
}
