/**
 * 输入校验
 *
 * 分两级：
 *   blocking —— 阻断估算，不给结果
 *   warnings —— 提示复核，不阻断
 *
 * 「新人」限定属于阻断级：排除过渡性养老金是 v1 成立的前提，
 * 仅靠文案提示无法阻止 1979 年出生者拿到低估 20% 的结果。
 */

import type { AggregateResult } from './aggregate.js';
import type { Dataset, UserInput, ValidationIssue } from './types.js';
import { fromYm, toYm, ymYear } from './ym.js';

export interface ValidationResult {
  blocking: ValidationIssue[];
  warnings: ValidationIssue[];
}

const MIN_INDEX = 0.4;
const MAX_INDEX = 3.0;

export function validateInput(
  input: UserInput,
  dataset: Dataset,
  valYm: number,
  agg: AggregateResult,
): ValidationResult {
  const blocking: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const target = dataset.policy.target_user;

  // 1. 出生年月格式
  let birthIdx: number | null = null;
  if (!input.birthYm) {
    blocking.push({ code: 'BIRTH_YM_REQUIRED', message: '请填写出生年月', field: 'birthYm' });
  } else {
    try {
      birthIdx = toYm(input.birthYm);
    } catch (e) {
      blocking.push({ code: 'BIRTH_YM_INVALID', message: (e as Error).message, field: 'birthYm' });
    }
  }

  if (birthIdx != null) {
    // 2. 下限：1980-01
    const minIdx = toYm(target.birth_ym_min);
    // 3. 上限：当前年月 − 16 年
    const maxIdx = valYm - 16 * 12;

    if (birthIdx < minIdx) {
      blocking.push({
        code: 'BIRTH_YM_TOO_EARLY',
        message:
          `本工具仅支持 ${target.birth_ym_min} 及以后出生的参保人。` +
          '更早出生者可能存在视同缴费年限，实际待遇会高于本工具估算值，建议使用国家社会保险公共服务平台测算。',
        field: 'birthYm',
      });
    }
    if (birthIdx > maxIdx) {
      blocking.push({
        code: 'BIRTH_YM_TOO_LATE',
        message: `出生年月不得晚于 ${fromYm(maxIdx)}（当前未满 16 周岁，不具备参保条件）`,
        field: 'birthYm',
      });
    }
  }

  // 4. 「新人」双条件之二：首次参保年月
  if (!input.noEmployeeRecord && agg.employee.months > 0) {
    if (!input.firstInsuredYm) {
      blocking.push({
        code: 'FIRST_INSURED_REQUIRED',
        message: '有职工参保记录时必须填写首次参加职工养老保险年月，用于判断是否存在视同缴费年限',
        field: 'firstInsuredYm',
      });
    } else {
      try {
        const firstIdx = toYm(input.firstInsuredYm);
        const minFirst = toYm(target.first_insured_ym_min);
        if (firstIdx < minFirst) {
          blocking.push({
            code: 'NOT_NEW_PERSON',
            message:
              `首次参保年月早于 ${target.first_insured_ym_min}，可能存在视同缴费年限，` +
              '本工具暂不支持过渡性养老金计算。建议使用官方渠道测算，以免低估。',
            field: 'firstInsuredYm',
          });
        }
        if (firstIdx + agg.employee.months - 1 > valYm) {
          warnings.push({
            code: 'MONTHS_EXCEED_FIRST_INSURED',
            message: '累计缴费月数与首次参保年月不匹配（按首次参保起算已超出当前年月），请复核',
            field: 'segments',
          });
        }
      } catch (e) {
        blocking.push({ code: 'FIRST_INSURED_INVALID', message: (e as Error).message, field: 'firstInsuredYm' });
      }
    }
  }

  // 5. 两侧月数不得同时为 0
  if (agg.employee.months === 0 && agg.resident.months === 0 && agg.unknownMonths === 0) {
    blocking.push({
      code: 'NO_MONTHS',
      message: '职工侧与居保侧缴费月数不能同时为 0，至少填写一侧',
      field: 'segments',
    });
  }

  // 6. 平均缴费指数区间，超范围提示但不拦截
  if (agg.employee.months > 0) {
    if (!agg.employee.hasIndex) {
      blocking.push({
        code: 'INDEX_REQUIRED',
        message: '有职工侧缴费记录时必须提供平均缴费指数，否则无法计算基础养老金',
        field: 'segments',
      });
    } else if (agg.employee.avgIndex < MIN_INDEX || agg.employee.avgIndex > MAX_INDEX) {
      warnings.push({
        code: 'INDEX_OUT_OF_RANGE',
        message:
          `平均缴费指数 ${agg.employee.avgIndex.toFixed(2)} 超出常见区间 ${MIN_INDEX}–${MAX_INDEX}，` +
          '请复核是否误填了缴费基数或社平工资',
        field: 'segments',
      });
    }
  }

  // 6c. 缴费基数法定上下限：社平的 60%–300%（指数 0.6–3.0）
  // 《社会保险法》及各地缴费基数上下限通知：低于下限按下限、高于上限按上限核定，
  // 灵活就业在 60%–300% 档次自选。因此任何一段的实际指数都不可能落在区间外。
  for (const seg of input.segments) {
    if (seg.type === 'resident' || seg.avgIndex == null) continue;
    const idx = Number(seg.avgIndex);
    if (!Number.isFinite(idx)) continue;
    if (idx < 0.6 || idx > 3.0) {
      blocking.push({
        code: 'INDEX_OUT_OF_RANGE',
        message:
          `缴费基数 ${seg.avgIndex} 倍超出法定上下限（社平的 60%–300%，即 0.6–3.0）。` +
          '请按社保记录上的缴费基数 ÷ 当年社平重新核对；0.1 或 100 这类数值不可能出现。',
        field: 'segments',
      });
      break;
    }
  }

  // 7. 账户余额与截止年月
  if (input.employeeBalance != null && input.employeeBalance < 0) {
    blocking.push({ code: 'NEGATIVE_BALANCE', message: '个人账户余额不得为负数', field: 'employeeBalance' });
  }
  if (input.residentBalance != null && input.residentBalance < 0) {
    blocking.push({ code: 'NEGATIVE_BALANCE', message: '居保账户余额不得为负数', field: 'residentBalance' });
  }

  const asOfRaw = input.balanceAsOfYm ?? input.segments.find((x) => x.balanceAsOfYm)?.balanceAsOfYm ?? null;
  if (asOfRaw) {
    try {
      if (toYm(asOfRaw) > valYm) {
        blocking.push({
          code: 'BALANCE_ASOF_FUTURE',
          message: `余额截止年月 ${asOfRaw} 晚于当前年月 ${fromYm(valYm)}，请复核`,
          field: 'balanceAsOfYm',
        });
      }
    } catch (e) {
      blocking.push({ code: 'BALANCE_ASOF_INVALID', message: (e as Error).message, field: 'balanceAsOfYm' });
    }
  }

  // 7b. 参保经历不得互相重叠，否则年限被重复计算
  const dated = input.segments
    .filter((x) => x.startYm && x.endYm !== undefined)
    .map((x) => {
      const start = toYm(x.startYm!);
      const end = x.endYm ? toYm(x.endYm) : valYm;
      return { start, end, type: x.type };
    })
    .sort((a, b) => a.start - b.start);

  for (let i = 1; i < dated.length; i++) {
    if (dated[i]!.start <= dated[i - 1]!.end) {
      blocking.push({
        code: 'SEGMENT_OVERLAP',
        message: `第 ${i} 段与第 ${i + 1} 段的参保时间重叠（${fromYm(dated[i]!.start)} 早于上一段结束的 ${fromYm(dated[i - 1]!.end)}），年限会被重复计算`,
        field: 'segments',
      });
      break;
    }
  }

  // 8. 退休年份下限
  if (birthIdx != null) {
    const retireYear = ymYear(birthIdx + (dataset.policy.retirement.cap_age_months[input.category] ?? 0));
    if (retireYear < 2026) {
      warnings.push({
        code: 'RETIRE_YEAR_BEFORE_2026',
        message: `按最晚退休年龄推算，退休年份为 ${retireYear} 年，早于本工具适用区间（2026 年起）`,
        field: 'birthYm',
      });
    }
  }

  // 9. 合并聚合层的告警
  warnings.push(...agg.warnings);

  return { blocking, warnings };
}
