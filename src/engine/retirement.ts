/**
 * 退休时点求解
 *
 * 法定退休年龄来自政策对照表（不在此处推导规则）；
 * 弹性区间在此处应用，并强制两条硬约束：
 *   1. 提前不得超过 3 年，且不得低于原法定退休年龄
 *   2. 延后不得超过 3 年
 */

import type { PolicyData, UserInput, ValidationIssue } from './types.js';
import { lookupRetirementAge } from './tables.js';
import { fromYm, toYm, ymYear } from './ym.js';

export interface RetirementResolution {
  statutoryAgeMonths: number;
  ageMonths: number;
  retireYmIndex: number;
  retireYm: string;
  retireYear: number;
  /** 相对法定年龄的实际偏移，负数为提前 */
  flexAppliedMonths: number;
  warnings: ValidationIssue[];
}

export function resolveRetirement(input: UserInput, policy: PolicyData): RetirementResolution {
  const warnings: ValidationIssue[] = [];
  const { ageMonths: statutoryAgeMonths, clamped } = lookupRetirementAge(
    policy,
    input.birthYm,
    input.category,
  );

  if (clamped) {
    warnings.push({
      code: 'RETIREMENT_TABLE_CLAMPED',
      message: `出生年月 ${input.birthYm} 超出政策对照表范围，退休年龄按表端取值 ${statutoryAgeMonths} 个月，请复核`,
      field: 'birthYm',
    });
  }

  const pref = input.retirePreference ?? 'statutory';
  const flex = policy.retirement.flexibility;
  const floor = flex.early_floor_age_months[input.category];
  const requested = Math.max(0, Math.min(36, input.flexMonths ?? 0));

  let ageMonths = statutoryAgeMonths;
  let flexAppliedMonths = 0;

  if (pref === 'early') {
    const wanted = Math.max(1, Math.min(flex.early_max_months, requested || flex.early_max_months));
    const candidate = statutoryAgeMonths - wanted;
    ageMonths = Math.max(floor, candidate);
    flexAppliedMonths = ageMonths - statutoryAgeMonths;
    if (candidate < floor) {
      warnings.push({
        code: 'EARLY_FLEX_FLOOR',
        message: `弹性提前 ${wanted} 个月后低于原法定退休年龄，已按原法定年龄 ${floor} 个月（${Math.floor(floor / 12)} 岁）执行`,
        field: 'flexMonths',
      });
    }
  } else if (pref === 'late') {
    const wanted = Math.max(1, Math.min(flex.late_max_months, requested || flex.late_max_months));
    ageMonths = statutoryAgeMonths + wanted;
    flexAppliedMonths = wanted;
  }

  const birthIdx = toYm(input.birthYm);
  const retireYmIndex = birthIdx + ageMonths;

  return {
    statutoryAgeMonths,
    ageMonths,
    retireYmIndex,
    retireYm: fromYm(retireYmIndex),
    retireYear: ymYear(retireYmIndex),
    flexAppliedMonths,
    warnings,
  };
}
