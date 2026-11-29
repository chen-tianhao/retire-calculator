/**
 * 险种归属判定与两侧汇总
 *
 * 核心原则（设计文档 4.1）：灵活就业 ≠ 自动算职工。
 * 判定依据只有险种字段，与就业身份无关。
 */

import type { ContributionSegment, SegmentType, ValidationIssue } from './types.js';

export interface SideAggregate {
  months: number;
  balance: number;
  avgIndex: number;
  hasIndex: boolean;
}

export interface AggregateResult {
  employee: SideAggregate;
  resident: SideAggregate;
  /** 无法判断险种的段数，对应月数合计 */
  unknownMonths: number;
  warnings: ValidationIssue[];
}

const EMPLOYEE_TYPES: ReadonlySet<SegmentType> = new Set<SegmentType>(['enterprise', 'flexEmployee']);

export function aggregate(segments: ContributionSegment[]): AggregateResult {
  const warnings: ValidationIssue[] = [];

  let empMonths = 0;
  let empBalance = 0;
  let indexWeighted = 0;
  let indexMonths = 0;

  let resMonths = 0;
  let resBalance = 0;
  let unknownMonths = 0;

  for (const seg of segments) {
    const months = Number.isFinite(seg.months) ? Math.max(0, Math.trunc(seg.months)) : 0;
    const balance = typeof seg.balance === 'number' && Number.isFinite(seg.balance) ? Math.max(0, seg.balance) : 0;

    if (EMPLOYEE_TYPES.has(seg.type)) {
      empMonths += months;
      empBalance += balance;
      if (typeof seg.avgIndex === 'number' && Number.isFinite(seg.avgIndex) && months > 0) {
        indexWeighted += seg.avgIndex * months;
        indexMonths += months;
      }
    } else if (seg.type === 'resident') {
      resMonths += months;
      resBalance += balance;
    } else {
      unknownMonths += months;
      warnings.push({
        code: 'UNKNOWN_SEGMENT_TYPE',
        message: '存在无法判断险种的参保记录，已排除在本估算之外。请到电子社保卡 → 参保信息确认险种名称',
        field: 'segments',
      });
    }
  }

  if (empMonths > 0 && indexMonths < empMonths) {
    warnings.push({
      code: 'PARTIAL_INDEX',
      message: '部分职工侧缴费经历未填平均缴费指数，指数仅按已填部分加权，结果偏差可能较大',
      field: 'segments',
    });
  }

  return {
    employee: {
      months: empMonths,
      balance: empBalance,
      avgIndex: indexMonths > 0 ? indexWeighted / indexMonths : 0,
      hasIndex: indexMonths > 0,
    },
    resident: { months: resMonths, balance: resBalance, avgIndex: 0, hasIndex: false },
    unknownMonths,
    warnings,
  };
}
